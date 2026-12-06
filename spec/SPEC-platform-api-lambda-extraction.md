# Move CipherCtrl UI’s Platform API reads to AWS Lambda

## Scope and recommendation

Move the Python Platform API routes consumed by the TypeScript BFF in CipherCtrl-UI from the ECS request path to an upstream API Gateway and Python Lambda. Keep the existing browser API, Cognito session, BFF authorization and workspace reader key. Reuse the Python handlers from the CipherCtrl-Plane repository and share the existing PostgreSQL database with the container during rollout.

Start with one Python read Lambda and an explicit gateway route allowlist. It can serve Overview, Discovery, Inventory, Risk, Graph, Integrations and report reads from the same package and connection budget. Split expensive routes into a separate function only if measurements show a need for separate concurrency or resource limits.

```mermaid
flowchart LR
    Browser --> BFF["Existing UI BFF and Cognito session"]
    BFF -->|HTTPS and workspace bearer key| Gateway["Platform read API Gateway"]
    Gateway --> Read["Python read Lambda in private subnets"]
    Read -->|TLS PostgreSQL| Proxy["RDS Proxy"]
    Proxy --> DB["Existing private RDS PostgreSQL"]
    ECS["ECS API, scheduler and workers"] --> DB
```

Source reviewed: CipherCtrl-Plane `da46722` and the current CipherCtrl-UI working tree. This covers the TypeScript BFF. CipherCtrl-Plane also runs a separate Python tenant BFF, which forwards platform session cookies to the ECS API and has a broader route inventory. Moving those consumers and retiring the entire container would require a separate inventory and migration. The existing ECS API also serves connector agents and administrative operations. Scheduler, per-tenant orchestrators, provisioner, connectors and migrations retain their current execution model in this phase.

## Route extraction inventory

All entries are `GET` under `/v1/workspaces/{workspace}`. The following inventory comes from the actual BFF calls, including conditional fallbacks. Handler modules are under `services/platform-api/app` in CipherCtrl-Plane.

| Consumer | Workspace paths | Python modules and contract notes |
| --- | --- | --- |
| Overview, Discovery overview, executive report | `/reports/overview` | `routes_reports.py`. Preserve the existing aggregate and optional section semantics. |
| Overview trend | `/history/readiness` | `routes_history.py`. Preserve `days=365&interval=month`. |
| Overview, Risk, CryptoBOM Applications, reports | `/risk/applications`, `/risk/assets`, `/risk/assets/{asset_id}` | `routes_risk.py`. Keep pagination, ordering, nullable fields, factor contributions and detail 404. |
| Inventory application filter | `/applications` | `routes_applications.py`. Preserve paging and totals. |
| Inventory, Code, IAM and Infrastructure | `/observations`, `/crypto-assets` | `routes_inventory.py`. Preserve surface, resource type, application, asset ID, text and quantum filters where used. Keep observation, resource and algorithm group identifiers distinct. |
| Inventory detail and CBOM download | `/assets/{asset_id}`, `/cbom` | `routes_data.py`. Preserve UUID validation and the CycloneDX envelope. |
| Network, Cloud & KMS, certificate download | `/endpoints`, `/keys`, `/certificates` | `routes_views.py`. Preserve `type=kms_key` and certificate export paging with `state=all`. |
| Discovery overview, scan history and integrations | `/runs`, `/connectors`, `/sources` | `routes_sources.py`. Expose only the listed reads. Preserve run array shape and filters, including `role=discovery` on Discovery overview. Keep existing BFF field projections. |
| Discovery overview and correlation review | `/correlations` | `routes_correlation.py`. Preserve status, match type, kind, query, counts and pagination. |
| Crypto Graph | `/graph` | `routes_graph.py`. Preserve aliases for edge endpoints, labels, and truncation. BFF requests `limit=200`. |
| Compatibility gaps | `/assets`, `/reports/coverage` | No matching list/coverage handler found in the reviewed API. The BFF relies on a 404 from `/assets` before using observations or crypto-assets. Coverage failure leaves the type facet unavailable. Confirm deployed revision behavior and either preserve it during rollout or implement the missing contracts separately. |

This is **18 implemented upstream operations** plus two compatibility probes. Source mutations, connection test and run polling endpoints belong to the separate [Integrations wiring spec](SPEC-integrations-api-wiring.md). Their presence in a shared Python router does not add them to the Lambda allowlist.

## How Lambda connects to PostgreSQL

1. Attach the read Lambda to private subnets in the Platform API VPC. Allow TCP 5432 from the Lambda security group to the proxy security group, then from the proxy security group to the database security group. Keep the DB private. Place the proxy against the existing RDS writer. The current Terraform lays out network in `10-network`, database in `30-data`, and application access rules in `50-app`. Give the new rules clear ownership so ECS rules survive the rollout. [Lambda with RDS](https://docs.aws.amazon.com/lambda/latest/dg/services-rds.html)
2. Use a proxy-compatible Secrets Manager secret for the existing RLS-scoped `cipherctrl_app` database role initially. The current Terraform emits database URLs, so inspect the existing secret shape and provide a username/password secret for the proxy if needed. Grant the proxy role access to that secret and its KMS key as required. Choose either IAM authentication from Lambda to proxy with scoped `rds-db:connect`, or password authentication from Lambda using the approved secret and a rotation-aware cache. IAM authentication requires a fresh token for each new physical client connection. Configure TLS with hostname verification and the correct trust bundle for the chosen endpoint. A Lambda that calls Secrets Manager from private subnets needs a reachable interface endpoint or NAT. [RDS Proxy connection and authentication](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/rds-proxy-connecting.html)
3. Keep the existing SQLAlchemy transaction dependency in `app/db.py`. On each invocation, the workspace dependency resolves the tenant from the bearer credential and checks the path. The DB dependency opens a transaction, resolves the active tenant in `public.tenants`, and runs `set_config('app.tenant_id', ..., true)` on that connection. API-key validation and handler SQL run in the same tenant context. Commit on success and roll back on failure. Reuse the engine across warm invocations and release each transaction at the end of the request. Never retain tenant context or a checked-out connection between invocations.
4. Preserve PostgreSQL row-level security. Run the existing role check as part of Lambda initialization, with bypass disabled. The database owner and migration credentials belong to the migration task. The read API still updates `api_keys.last_used_at` on qualifying requests, so a PostgreSQL reader endpoint or transaction marked read-only would break existing authentication behavior. Any proposal to use a replica needs a separate design for that write and revocation consistency.
5. Start with one SQLAlchemy pool connection per warm environment and zero overflow, retain connection pre-ping, and keep psycopg automatic prepared statements disabled as in the current engine. Benchmark a no-pool configuration if long-lived client connections pin backend sessions. Size reserved concurrency against the database connection budget after accounting for ECS services, migrations and operational headroom. Set connect, pool wait, proxy borrow and statement timeouts within the BFF deadline. Measure pinning with the actual tenant `set_config` query, including warm invocations switching workspaces. Treat multiplexing as an optimization and never weaken tenant isolation to improve it. [RDS Proxy pinning](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/rds-proxy-pinning.html)

For environments where a proxy is unsupported or deferred, a direct TLS connection to the private RDS writer is an alternative. Use strict reserved concurrency and a small pool, and budget for idle warm connections as well as active requests. Local PostgreSQL on a developer machine is suitable for local handler development. The deployed Lambda needs reachable AWS database infrastructure.

## Implementation and rollout steps

1. **Freeze the baseline.** Generate the tenant OpenAPI from the exact Plane revision being deployed and compare the route table above with the deployed container. Capture representative responses and failures with a seeded workspace, including both compatibility probes. Record latency, payload sizes and current BFF deadlines. Check whether any other consumers will use the new origin.
2. **Extract a read app in CipherCtrl-Plane.** Create a Lambda entry point that builds a FastAPI app from explicitly selected existing routes, preserving their models, dependencies, middleware and error handling. Keep both deployment entry points on one shared source tree. Avoid mounting mixed read/write routers wholesale. The existing `app.main` lifespan performs both the RLS check and tenant bootstrap. Move bootstrap responsibility to the existing provisioning lifecycle for this entry point and keep the RLS check. Ensure migrations run ahead of both deployments using the existing migrate task with backwards-compatible schema changes.
3. **Package the Lambda.** Build a Python 3.12 ZIP artifact using a compatible Linux build environment and the same architecture as the function. Include psycopg and other native dependencies, `libs/common`, and connector registry YAML or other runtime data required by included handlers. Set paths explicitly and verify that the package imports in a clean Lambda-compatible environment. Add a pinned ASGI adapter such as Mangum, with an explicit initialization and lifespan strategy. Select only required files and lock dependencies. There is no Uvicorn process to launch in Lambda.
4. **Provision the upstream gateway, Lambda and database path.** Define explicit gateway method/path routes and a matching app allowlist. Configure network access, proxy and IAM through Plane infrastructure. Preserve the existing workspace bearer authentication over HTTPS. Map unmatched paths to a compatible 404 so the `/assets` probe still triggers fallback. A public regional gateway secured by the existing bearer contract permits the current BFF HTTPS client to work without signing changes. If a private gateway or IAM authorization is required, plan BFF VPC connectivity and/or SigV4 request signing as part of the rollout. Keep browser traffic on the existing UI API gateway.
5. **Validate in staging.** Compare Lambda and ECS results through the same BFF fixture or authenticated staging flow. Include empty and populated data, null and zero values, UUID errors, wrong-workspace access, revoked keys, schema changes, independent partial failure and every report download backed by these reads. Exercise consecutive tenant A/B requests through warm environments and the proxy. Load test Overview and Discovery fan-out, graph and large CBOMs against BFF deadlines and gateway/Lambda payload limits. Preserve BFF bounds, including the 1 MiB default upstream body limit and 4 MiB CBOM limit. Verify job processing continues while reads run.
6. **Canary by environment or workspace.** Point the selected BFF deployment's `BFF_PLATFORM_API_ORIGIN` to the new HTTPS origin. Keep its workspace and reader secret configuration. Because this origin is shared by the enabled read domains, confirm all required paths are ready before switching a BFF deployment. Watch read errors, timeouts, BFF partial results, Lambda throttles and duration, proxy connection borrow latency, pinned sessions and DB load. Roll back by restoring the prior origin and redeploying the BFF configuration. Keep the ECS origin reachable during the rollback window.
7. **Close the migration.** Record the accepted route inventory, DB configuration, concurrency limits, dashboards and rollback owner. Remove any superseded route exposure only after callers are confirmed migrated. The container still has consumers outside the read migration, so removing its service is a separate change.

## Open decisions and acceptance gates

| Decision | Required evidence |
| --- | --- |
| Which clients move? | Confirm the target is CipherCtrl-UI only or also Plane's tenant BFF, admin UI and external clients. Include scheduled or connector clients if the objective is full container retirement. |
| What does the target database support? | Confirm deployed PostgreSQL engine/version, VPC/subnets, proxy support, secret shape and rotation owner. Measure actual connection headroom before setting concurrency. |
| How private should the upstream gateway be? | Choose regional bearer-authenticated HTTPS or private/signed access. Confirm the current BFF's network path and any authentication changes required before cutover. |
| Can the proxy reuse connections effectively? | Compare pinning, connection churn and tail latency under the actual RLS and API-key workload. Confirm tenant isolation across warm requests and failed transactions. |
| Do both compatibility probes match production? | Verify `/assets` and `/reports/coverage` against the deployed OpenAPI and endpoint responses. Record the required 404 or working response before canary. |
| Can large reads meet the synchronous envelope? | Measure CBOM size, certificate pages, risk scans and Overview fan-out on a populated workspace. Agree response parity and latency targets before canary. A move to asynchronous export would require a separate contract if limits are exceeded. |

Primary local references include [BFF call sites](../apps/bff/src/platform-read-models.ts), [the Platform API client](../apps/bff/src/platform-api.ts), and the sibling Plane files `services/platform-api/app/{main,db,security,workspace}.py`, `services/platform-api/Dockerfile`, and `iac/README.md`.
