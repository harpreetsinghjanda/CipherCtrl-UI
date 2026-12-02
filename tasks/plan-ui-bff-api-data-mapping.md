# Plan: Verify and align UI, BFF, and API data mappings

## Goal

Make every data point shown by Overview, Discovery, Crypto Graph, and Integrations traceable from its source API response through the BFF projection and UI adapter to the rendered label or value. Correct field selection and transformations where the current contract supports them. Record data that needs a backend/API capability instead of filling it with fixture assumptions or UI calculations.

The verification work also includes separating the deployed BFF into domain Lambdas for the page/API groups where that boundary is useful. Keep this driven by API operation ownership and shared dependencies; do not create one Lambda for every individual UI page by default.

## Current understanding and constraints

- The reference [UI data map](../docs/ui-data-map-overview-discovery-graph-integrations.md) describes the CipherCtrl-Plane `/v1/workspaces/{workspace}/...` API. The browser keeps same-origin `/api/*`; the BFF must adapt upstream responses. The supplied OpenAPI 3.1.0 schema has schema-shaped examples in [upstream-api-mock-responses.json](../apps/bff/test/fixtures/upstream-api-mock-responses.json). These examples are synthetic and are not connected to the current BFF.
- The API schema has a relative `../` server URL. The API code also accepts manually created workspace API keys via `Authorization: Bearer cck_<workspace>.<secret>`, although this auth option is missing from the supplied OpenAPI operation security. Phase 1 uses a manually provisioned `reader` key per configured workspace, stored in Secrets Manager. Automatic API-key provisioning and Cognito-user linking are deferred. Do not forward Cognito credentials or fall back to mock data in live mode.
- This AWS pilot currently returns synthetic fixture data. A mapped value is not evidence that a live backend can supply it.
- The implementation now routes the current page API groups to six domain Lambdas (`AuthFunction`, `OverviewFunction`, `DiscoveryFunction`, `InventoryFunction`, `AnalysisFunction`, `IntegrationsFunction`). `PilotBff` remains deployed without an API Gateway route as the rollback target. See the route table in [the AWS deployment guide](../docs/aws-pilot-deployment.md).
- Current relevant calls are `GET /api/overview`, `GET /api/discovery/runs`, `GET /api/discovery/{code,network,iam,cloud-kms,infrastructure}`, `GET /api/graph`, and `GET /api/integrations/sources`. The Discovery surface routes currently share the asset-list response contract. The UI currently displays a subset of those fields.
- BFF remains the boundary for authorization, validation, projection, and data-source adaptation. The UI should format and display returned values; it should not invent authoritative counts, severity, status, or connector relationships.
- Preserve semantic distinctions among `0`, `null`, missing, empty, partial, unavailable, and demo data.

## Work sequence

### 1. Decide the Lambda boundaries and API routing

Map API operations to bounded domains, then compare the operational cost of one shared Lambda with a small set of domain Lambdas. Candidate domains are:

| Candidate Lambda | Routes / operations |
| --- | --- |
| Auth and session | `/api/auth/*`, `/api/session`, `/api/navigation/access`, `/api/config/features` |
| Overview | `/api/overview` |
| Discovery | `/api/discovery/*` (surface lists and scan history) |
| Inventory and risk | `/api/assets/*`, `/api/risk`, report downloads if their data source and authorization boundary are shared |
| Graph | `/api/graph` and later graph-specific queries |
| Integrations | `/api/integrations/*` and only the source operations actually supported by the backend |

Treat these as candidates, not a mandate to create six functions. Merge small domains whose dependencies, traffic, or release lifecycle are tightly coupled. Split only where independent scaling, smaller blast radius, distinct permissions, or ownership justifies the added deployment and observability work. Keep API routes grouped by operation/domain, not by visual page when multiple pages consume the same operation.

For the selected design, specify API Gateway route-to-function mapping, common request/response and error contracts, shared session validation, Cognito callback ownership, DynamoDB table access, origin-header validation, log correlation/request IDs, and dependency packaging. Every function must enforce the same subject allowlist and session policy. Give each function only the DynamoDB/Cognito/Secrets Manager permissions it needs. Decide whether common auth/session code is a versioned shared package or a Lambda layer; avoid copying diverging authorization implementations into each handler.

The API Gateway route cutover is implemented in the SAM template, with `PilotBff` retained for rollback. Verify deployed route dispatch and cross-function shared sessions before retiring the fallback; preserve the CloudFront `/api/*` origin and browser URLs.

**Acceptance:** An architecture decision records the chosen function boundaries and tradeoffs; every current and planned API route maps to exactly one handler; common authentication behavior and least-privilege permissions are defined; the cutover and rollback sequence is documented.

### 2. Establish an end-to-end mapping inventory

For every Overview card/chart/list row, Discovery card/tab/column, Graph node/edge/detail, and Integrations card/table field, record:

| Required mapping field | Meaning |
| --- | --- |
| UI location and label | The rendered consumer and the exact claim shown to the user |
| UI request | Method, same-origin route, query parameters, and request timing |
| BFF handler and projection | Authorization, accepted query, response shape, and any field removal/renaming |
| Upstream API source | Endpoint, response property, page/limit, and workspace scope; mark `fixture-only` or `not available` when applicable |
| Transformation | Formatting, aggregation, joins, sorting, units, and null/zero handling |
| Status/evidence | Verified, mismatch, unsupported, or needs API decision, with fixture/response and file references |

Trace calls from the component's `useRead`/`request` through `apps/bff/src` and `apps/bff/fixture` to fixture JSON and the supplied OpenAPI schemas. Do not infer an upstream API field from a similarly named UI field. Compare with redacted live responses when available.

**Acceptance:** Every visible data point in the four areas has a completed row; each row identifies the API call and exact BFF/UI field path or explicitly says it is UI-only or unavailable.

### 3. Reconcile source-map findings with the current contracts

Review the source map's findings below against the current UI/BFF and supplied OpenAPI schema. Mark each as fixed, still present, not applicable to this port, or blocked by a missing API capability:

- **Overview:** OpenAPI `/reports/overview` (`OverviewOut`) supplies exact expiry count, assessed counts, risk status maps, algorithms, certificate rows, and other aggregates. Its `inventory_by_quantum_status` is an object; `algorithms_in_use` items use `name/assets/quantum_status`; expiry rows use `not_after/days_left`. The current BFF/UI contract uses different shapes and needs one explicit projection. Do not call duplicate `/risk/summary` without a visible consumer.
- **Discovery summary and cards:** distinguish source status/count from asset counts; replace static category counts and derived “30d” labels only when the API provides the needed time window and counts. Do not display a `surfaces[]` mapping unless the current BFF contract has it.
- **Discovery rows:** use OpenAPI `/observations?surface=Code`, `/endpoints`, `/certificates`, and `/keys`; map their declared IDs and fields. Verify Code location/provider/branch availability, Network endpoint/certificate fields, Cloud key state versus rotation, and authoritative `quantum_status`. Test row links against the IDs expected by the CryptoBOM detail route.
- **Discovery capabilities:** IAM, Infrastructure, correlation review, and scan/source operations need an explicit BFF/API route and contract before their UI is presented as live. Record absent routes as blocked scope, not empty live data.
- **Graph:** adapt upstream `GraphOut` (`nodes`, `edges`, totals, `truncated`, `limit`) into the current BFF/UI shape or approve a compatible public extension. Preserve IDs and only map edge direction/relation semantics established by the API. Use `truncated` to expose partial data; support filters/impact only if a visible consumer requires them.
- **Integrations:** map the current connector catalogue and source projections. Verify surface grouping and enabled state. Do not show connection health, last-run status, or CRUD actions unless those fields/routes exist in the current BFF contract.

**Acceptance:** The reference map's defect table has a disposition for every item, with no source API route copied into the UI as if it were a current BFF route.

### 4. Resolve upstream runtime configuration and authentication

- Confirm the absolute HTTPS origin for the schema's relative `../` server URL.
- Manually create a workspace API key with role `reader`, a unique BFF-specific name, and a finite expiry (recommended 90–180 days, within the API maximum of 365 days). The API returns the key secret once; place the complete key in Secrets Manager. Do not add automatic key provisioning or Cognito-user linking in this phase.
- Update the API OpenAPI contract to document the already-implemented workspace-key bearer scheme as an alternative to the human `cc_session` cookie scheme on tenant data routes. Keep admin-only API-key create/rotate/revoke routes session-authenticated and connector-agent bearer credentials distinct. No API login response or `session_expires_at` change is required for this BFF flow.
- Define a server-side allowlisted mapping from the authenticated BFF session workspace to the API workspace slug. Do not take the upstream workspace from an untrusted query parameter.
- Store manually configured credentials server-side in Secrets Manager. Scope each data Lambda's access to only its required secret. Keep upstream API origin configurable independently from secrets.

**Acceptance:** No unresolved origin or workspace mapping is silently filled with assumptions; a manual reader key authenticates only to its embedded workspace and can read intended endpoints; mock and live modes are explicit and live mode never falls back to mocks.

### 5. Define and validate the canonical BFF contracts

For each route, document request/response types and property provenance. Implement an injectable upstream transport with an explicit local mock mode using the schema-shaped bundle, and a live mode using the approved API origin and credential provider. Validate upstream responses at the BFF boundary; reject unsupported browser query parameters; bound paging; and use consistent error envelopes. Keep the browser contract stable unless an approved UI change is required. Live mode must return safe errors on upstream auth, timeout, JSON/schema, or availability failures and must never fall back to mocks.

Prioritize field-level projections from `OverviewOut`, `ObservationPage`, `EndpointPage`, `CertificatePage`, `KeyPage`, `RunOut[]`, `GraphOut`, `ConnectorOut[]`, and `SourceOut[]`. Potential public-contract extensions include per-surface records and graph truncation metadata; only add them if the UI requires the fields and their semantics are approved. Do not invent IAM/Infrastructure records, connector health, or key rotation.

**Acceptance:** A response contract exists for every UI request, and BFF projection tests demonstrate valid, empty, partial, unauthorized, and upstream-failure behavior without converting missing data to zero.

### 6. Implement fixes as vertical UI-to-BFF-to-API slices

Implement one area at a time in dependency order: Overview; Discovery summary and Scan History; Code/Network/Cloud rows and navigation; Graph; Integrations. For each slice, feed both schema-shaped mock responses and, when available, redacted live responses through the same BFF client; update BFF projection and types, UI adapter and presentation; and verify exact fields, joins, IDs, pagination, and null/empty/error states. Keep presentation transforms small and centralized. Leave unsupported values visibly unavailable or remove misleading columns/claims after product review.

**Acceptance:** For each slice, a known fixture/API value can be followed unchanged (or through a documented transform) from response to the expected rendered element. Links open the corresponding resource. No static catalogue or guessed join overrides an authoritative API field.

### 7. Verify end to end and reconcile the data map

- Contract checks: route, query validation, schema, auth/authorization, pagination, response projection, and error status.
- Lambda routing checks: API Gateway dispatches each route to its intended function; each function's cold start, timeout, permissions, logs, and error response are checked independently; authenticated API calls work across function boundaries with the shared DynamoDB session.
- Data cases: exact zero, null/missing, empty list, duplicate/reference mismatch, more rows than one page, partial/truncated results, and stale/failed source status.
- Browser checks: inspect request URL/parameters and response body, then assert the rendered value, label, status, and navigation target for each mapping row. Exercise reload, paging, filtering, and direct links where present.
- Compare the 16 mock bodies against OpenAPI 200 schemas, then compare actual live responses with the schema and mock fixtures; keep credentials, cookies, and personal data out of captured evidence.
- The mapping document separates original source UI routes from the current port and records schema candidates, BFF projections, mock provenance, and unsupported values. Live wiring remains blocked on origin/credential/session decisions and redacted API responses; deployed/browser verification also needs an AWS deployment window.
- Rebuild and deploy the pilot only after local contract and browser checks pass; confirm deployed Lambda/API responses against the same mapping rows.

**Exit criteria:** All visible values are traceable; every mismatch is fixed or explicitly blocked; contract and browser checks pass for each completed slice; the map reflects the shipped code; and remaining live-backend dependencies are listed with an owner/source requirement.

## Dependencies and risks

- The OpenAPI schema and schema-validated mock response bundle are available; upstream origin, workspace mapping, OpenAPI documentation for the existing bearer-key path, representative redacted live responses, and a BFF upstream adapter are still required to establish runtime mappings.
- IAM and Infrastructure data, correlations, integration health/operations, key rotation, exact high-cardinality counts, and graph-wide filtering may need backend work and product decisions.
- The existing fixture dataset cannot establish production values or behavior. Keep `demo`/partial markers visible during the pilot.
- A label or denominator correction can change what users infer even when the numerical API response is unchanged; confirm semantics against the product/API owner.
- Multiple functions add deployment resources, cold starts, logs, IAM policies, and failure points. A split that does not produce useful isolation or scaling is not an improvement; retain a small domain-oriented function set.

## Likely files

- `docs/ui-data-map-overview-discovery-graph-integrations.md`
- `docs/frontend-port-handoff.md`
- `components/analyst/overview.tsx`
- `components/analyst/discovery.tsx`
- `components/analyst/graph.tsx`
- `components/analyst/integrations.tsx`
- `apps/bff/src/overview.ts`
- `apps/bff/src/app.ts` and domain route registration
- `infra/hosted-pilot.template.yaml` API Gateway routes and Lambda resources
- `infra/build-aws.ps1` and deployment artifact packaging
- `apps/bff/src/asset-list.ts`
- `apps/bff/src/discovery-runs.ts`
- `apps/bff/fixture/*`
- `apps/bff/test/fixtures/*`
- `e2e/analyst.test.mjs`
