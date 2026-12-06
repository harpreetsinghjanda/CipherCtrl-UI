# Integrations API wiring

This spec covers the existing analyst page and the API contracts available for future source administration. It is based on the local CipherCtrl-Plane source at revision `da46722`. Endpoint availability in a deployed environment still needs confirmation against that environment's tenant OpenAPI and connector catalogue.

## Platform API inventory

All paths below are relative to `/v1/workspaces/{workspace}`. The connection-test route description mentions `/v1/jobs/{job_id}`, but the router mounts the polling endpoint under the workspace prefix.

| Method and path | Minimum role | Response and use |
| --- | --- | --- |
| `GET /connectors` | Reader | Array of registered connector manifests. Includes type, version, display name, role, capabilities, default schedule, and config and credential schemas. Registration alone does not establish worker availability. |
| `GET /sources` | Reader | Array of configured source instances, ordered by name. Includes schedule, scope, credential presence, config and latest run. Stored credential values are excluded upstream. |
| `GET /runs?source_id={uuid}` | Reader | Source run history. Supports status, surface, role, name search and `limit` (1–200) / `offset`. Returns an array without a total, ordered by start time and ID descending. |
| `GET /runs/{run_id}` | Reader | Run progress, counts and diagnostics. Includes rejected payloads, which must be excluded from a browser summary. |
| `GET /jobs/{job_id}` | Reader | Connection test job with source ID, timestamps, status and result. Status is queued, running, done or failed. The result can include connector-supplied text. |
| `POST /sources` | Admin | `201 SourceOut`. Creates a named source from a registered connector type, config, credentials and optional cron. Scheduling defaults to disabled. A duplicate name returns 409 and validation failures return 422. |
| `PATCH /sources/{source_id}` | Admin | `200 SourceOut`. Updates name, config, schedule or stored credentials. A supplied config object replaces the prior object. A nonempty credentials object replaces stored credentials. Empty or null credentials do not clear them. |
| `POST /sources/{source_id}/test` | Admin | `202 {job_id}`. Queues a connection test without ingestion. Poll the workspace job endpoint. |
| `POST /sources/{source_id}/run` | Admin | `202 {run_id}`. Queues a manual run. Returns 409 if that source already has an active run. Poll the workspace run endpoint. |
| `DELETE /sources/{source_id}` | Admin | `204`. Removes the source, its stored credentials and its runs. Retains discovered assets. |

Identifier routes use UUIDs. An invalid UUID fails request validation. A valid UUID with no record in the selected workspace returns 404. The reviewed router has no standalone source detail, connector detail, run cancellation, or run retry endpoint. Connector registration, job claiming, credential exchange and result reporting are agent operations. The reviewed tenant routes provide no provider OAuth start, callback or revocation contract.

## Current browser wiring

- `GET /api/integrations/sources` is the Integrations page's sole BFF route and is routed to the hosted Integrations function. It independently reads `/connectors` and `/sources`, projects allowlisted fields, and reports availability separately for the catalogue and source list. A live read failure never switches to demo data.
- The catalogue joins configured instances by exact connector type. Category filtering applies to catalogue cards. The configured source table remains visible across categories.
- The BFF currently excludes manifest schemas, source config, credential presence and raw diagnostics. The UI shows schedule enablement and latest run outcome separately. Preserve the distinctions between no configured source, never run, unavailable, and a terminal outcome.
- The Cognito session and Integrations feature gate authorize the browser request. The BFF uses a server-side workspace reader key upstream. Cognito analyst group membership does not grant Platform API admin access.

## Proposed implementation

1. Keep the existing combined read for the page. If source history is wanted in Integrations, add a paged source-scoped read under the Integrations authorization gate, using the existing Discovery run projection where practical. Validate the source ID and preserve workspace scope. Request one extra row within the upstream limit to determine whether there is another page. Show records processed, assets created and context sync counts as separate measures.
2. Gate source administration on an approved identity-to-role model and workspace permissions. Map BFF routes explicitly to the permitted operations and add the corresponding hosted route mappings. Use a separate server-side write identity with the narrowest approved scope. Authorize every mutation and poll request, enforce browser CSRF protection, and record the acting user in the audit trail without including secrets.
3. Use connector schemas for an authorized create/edit form once the supported schema subset and field projection are agreed. Keep credential inputs write-only. Allow schedule pause/resume through PATCH and require a valid cron to enable scheduling. Label credential replacement, schedule pause and source deletion distinctly.
4. Treat Test connection and Run now as asynchronous. Show Queued on acceptance, poll with a deadline and backoff, stop on terminal status or navigation, and refresh the source summary. Prevent duplicate submission and do not automatically replay mutations after ambiguous timeouts. Project only safe status, timestamps, counters and approved error codes. Bind job and run results to the authorized source and workspace before returning them.
5. Keep provider OAuth and revocation as separate work. Confirm the lifecycle contract before adding Connect or Re-authenticate buttons that imply a provider sign-in flow.

## Questions, doubts and open items

| Priority | Decision or evidence needed |
| --- | --- |
| Blocking writes | Who can create, edit, test, run or delete, and are permissions workspace-wide or source-specific? Can the Platform API issue a scoped write identity, and how will a Cognito actor be attributed when the API audit identifies a bearer key by name? |
| Blocking credentials | Which connectors and credential kinds are in scope? Which schema features are supported by the form? Should replacement include a test step, and is there a supported way to remove credentials without deleting the source? |
| Blocking diagnostic display | Can the API expose structured safe error codes and a summary-only run response? Current config, scope, validation errors, job messages, run errors and rejected payloads can contain sensitive data. |
| Blocking destructive controls | Should the UI offer pause, delete, or both? Confirm audit and retention requirements, plus deletion behavior while jobs or runs are active. Provider credential revocation needs its own contract. |
| Operational status | Define what “connected” means. Current manifests show registration, `has_credentials` only shows presence, `enabled` is scheduling, and the latest run is historical. Decide whether worker heartbeat, last successful run or test freshness requires a new read. |
| Connector capabilities | Confirm per-connector test/run support in the deployed manifests and whether the backend enforces capability flags. The queue handlers reviewed do not visibly check those flags before dispatch. |
| Scheduling and concurrency | Confirm cron timezone and supported syntax, duplicate-name behavior on PATCH, test deduplication, and handling of concurrent edits and an ambiguous mutation response. |
| Scale and compatibility | Connector and source lists are unpaged. Agree expected workspace size and an upstream pagination contract if required. Confirm supported run states across API revisions. A single unexpected run state currently marks the entire source list unavailable in the BFF. |
| Product scope | Decide whether Integrations owns source history or links to a source-filtered Discovery view. Source-specific asset totals need a deduplicated aggregate; run record counts cannot stand in for it. |

## Acceptance criteria

- Confirm advertised paths, roles and connector capabilities in the target environment. Document any local and hosted differences.
- Verify the catalogue and source list load independently, show zero/multiple instances correctly, and preserve distinct schedule and run states. Verify unknown connector types and malformed or unavailable upstream responses.
- For any approved history or administration work, verify source and workspace isolation, reader denial for writes, CSRF, clean handling of 404/409/422, bounded polling, and exclusion of credentials and raw diagnostics from browser responses and logs. Verify the hosted and local routes separately.

## Source references

- Platform API: sibling repository `services/platform-api/app/routes_sources.py`, `routes_agent.py`, `schemas.py`, `security.py` and `workspace.py`.
- Current wiring: [Integrations UI](../components/analyst/integrations.tsx), [BFF projection](../apps/bff/fixture/integrations.ts), [live reads](../apps/bff/src/platform-read-models.ts), [hosted template](../infra/hosted-pilot.template.yaml), and [source lifecycle gate coverage](../apps/bff/test/source-lifecycle-gate.test.ts).
- Product reference: [Integrations mock parity](SPEC-mock-parity.md#integrations).
