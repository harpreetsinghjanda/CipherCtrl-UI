# Spec: UI/BFF/API Data Mapping — V1

**Status:** Approved by user on 2026-11-29; BFF-to-API wiring specified  
**Capability:** `ui-bff-data-mapping`  
**Date:** 2026-11-29  
**Depends on:** [`bff-domain-lambdas`](SPEC-bff-domain-lambdas.md)

## Objective

Make every data-bearing value in Overview, Discovery, Crypto Graph, and Integrations traceable through the current UI request, owning BFF handler, upstream API/fixture field, and rendered value. Correct mappings and misleading labels when authoritative data exists. Identify missing upstream capabilities explicitly instead of synthesizing production-looking values in the browser.

This spec reconciles the [source UI data map](../docs/ui-data-map-overview-discovery-graph-integrations.md), the current Next.js app/BFF, and the supplied CipherCtrl-Plane OpenAPI 3.1.0 schema (API version 0.1.0). The browser keeps same-origin `/api/*`; the BFF calls upstream `/v1/workspaces/{workspace}/...`. The schema defines upstream contracts but does not establish that the current BFF already calls them.

The hosted pilot uses synthetic data and must continue to show the existing demo/partial state. Fixture parity alone does not establish a production mapping.

## Upstream contract and mock evidence

- Schema source: supplied `openapi.json`, title `CipherCtrl-Plane API`, version `0.1.0`, OpenAPI `3.1.0`. Its server URL is relative (`../`); configure a separate absolute HTTPS API origin for each environment.
- The platform API implements manually created workspace API keys sent as `Authorization: Bearer cck_<workspace>.<secret>`; those keys are stored hashed, role-limited, expirable, rotatable, and revocable. The originally supplied OpenAPI snapshot omits this option; the API generator now documents it as a separate bearer scheme and an alternative to the `cc_session` cookie on non-admin workspace operations. Its connector-agent bearer scheme remains separate. The BFF uses a manually provisioned `reader` workspace API key and must not use the API `cc_session` cookie login flow.
- Contract-shaped examples for 16 read operations are in [`upstream-api-mock-responses.json`](../apps/bff/test/fixtures/upstream-api-mock-responses.json). They validate against the corresponding 200 JSON schemas. They are all synthetic examples; they are not captured production responses, a mock HTTP server, or a live BFF data source.
- The BFF keeps `BFF_UPSTREAM_ORIGIN` rejected by standard configuration. Its server-side Platform API client supports opt-in live reads for Overview, Discovery runs, Graph, and Integrations. Discovery asset tabs, Inventory, and Reports still use fixture/unavailable behavior. These live paths validate the Cognito session before upstream access and never fall back to fixtures on error.

## Approved UI route to upstream API ownership

Keep the existing browser routes and domain Lambda ownership. The BFF uses the following upstream operations to populate those routes; it validates upstream bodies, projects into the existing public BFF response where that is sufficient, and records any intentional public contract extension before changing UI types.

| BFF domain / browser route | Upstream OpenAPI operations | Mapping notes |
| --- | --- | --- |
| `OverviewFunction` — `GET /api/overview` | `GET /v1/workspaces/{workspace}/reports/overview` (`OverviewOut`) | Implemented projection for crypto assets, findings, quantum-vulnerable assets, expiry count/list, readiness, quantum status rows, and algorithm rows. Converts API `assets` to `asset_count`, `quantum_status` to boolean vulnerability where defined, `not_after` to `expires_at`, and status count map to rows. |
| `DiscoveryFunction` — `GET /api/discovery/code` | `GET /v1/workspaces/{workspace}/observations?surface=Code` (`ObservationPage`) | Project observation identifiers and fields without fabricating provider, branch, file/line, or quantum status. `evidence` is an open object, not a guaranteed code schema. |
| `DiscoveryFunction` — `GET /api/discovery/network` | `GET /v1/workspaces/{workspace}/endpoints` (`EndpointPage`); `/certificates` (`CertificatePage`) only if a rendered field is absent from `EndpointRow` | `EndpointRow` already supplies endpoint, TLS, certificate reference/key, risk, HNDL, and quantum fields. Join certificate rows only by exact `certificate_id`/certificate `id`; unmatched links remain unavailable. |
| `DiscoveryFunction` — `GET /api/discovery/cloud-kms` | `GET /v1/workspaces/{workspace}/keys` (`KeyPage`) | Use `key_state` only as key state, never as rotation. Use `quantum_status` from the API. |
| `DiscoveryFunction` — `GET /api/discovery/iam` and `/infrastructure` | No dedicated typed response in the supplied schema | Do not return an empty success as if there were no records. Keep these views explicitly unavailable unless the API owner confirms a supported `observations` surface/value and field contract. |
| `DiscoveryFunction` — `GET /api/discovery/runs` | `GET /v1/workspaces/{workspace}/runs` (`RunOut[]`) | Implemented. Upstream is an array, while browser BFF route is paginated `{items,has_next}`. Request bounded `limit+1`, return only `limit`, compute `has_next`, and preserve nullable `finished_at`. |
| `AnalysisFunction` — `GET /api/graph` | `GET /v1/workspaces/{workspace}/graph` (`GraphOut`) | Project stable asset IDs and directed asset-to-algorithm edges, whose relation names describe use roles such as key exchange or signing; set `partial` from `truncated`; reject malformed node references. |
| `AnalysisFunction` — `GET /api/risk` and `GET /api/risk/applications` | `GET /v1/workspaces/{workspace}/risk/assets`, `/risk/assets/{id}`, and `/risk/applications` | Implemented. The applications route is paged and returns the authorized read-model fields used by Risk and CryptoBOM Applications. |
| `IntegrationsFunction` — `GET /api/integrations/sources` | `GET /v1/workspaces/{workspace}/connectors` (`ConnectorOut[]`) and `/sources` (`SourceOut[]`) | Implemented safe projection. Project catalogue fields and source `id/name/connector_name/enabled/last_run_at`. `enabled` is not connection health. Do not return `config`, credentials, or secret values. No source mutations are connected. |

`GET /risk/summary`, `/history/readiness`, `/reports/coverage`, `/applications`, and `/findings` are not additional calls required by the current four ported pages unless a visible field or inspected UI consumer is approved to use them. Avoid fetching the same aggregate twice.

### Upstream identity, workspace, and failure boundary

- Browser Cognito identity and upstream API identity are separate. Never forward the browser's Cognito session cookie, Cognito tokens, or client secret as upstream API credentials.
- Resolve the upstream workspace from the authenticated server-side session and an allowlisted workspace mapping. Never accept an arbitrary workspace slug from browser query/path input beyond the selected BFF route's validated mapping.
- Phase 1 uses a manually provisioned, least-privilege `reader` workspace API key per configured workspace. Store the complete key in Secrets Manager and map it server-side to the API workspace slug. No automatic key provisioning or Cognito-sub-to-API-user linking is in scope; per-user API identity mapping is deferred. BFF authorization remains mandatory for each Cognito session.
- The API implementation already supports workspace keys through `POST /v1/workspaces/{workspace}/api-keys` (admin-only; roles `reader`/`analyst`, optional expiry up to 365 days, secret returned once) and authenticates them on tenant routes via `Authorization: Bearer cck_<workspace>.<secret>`. It supports list, rotate (old secret stops working immediately), and revoke. Use a manually provisioned `reader` key for the BFF; do not add automatic key provisioning or Cognito-user linking in this phase.
- The API OpenAPI generator now documents a distinct workspace API-key bearer security scheme and declares it as an alternative to `APIKeyCookie` for non-admin tenant operations. API-key management remains admin-only under the human session, and connector-agent bearer credentials remain separate. Contract assertions are added in the API repo; execution remains pending in an environment with pytest installed.
- No `session_expires_at` extension or API login endpoint change is needed for BFF data calls when using API keys. The existing API cookie login is a separate human browser flow; `Secure` is controlled by `cookie_secure` and defaults to false, so production API deployments must set it true for browser-cookie users.
- Keep API origin and API key server-side. Store the manually created key in Secrets Manager, scope access to only data Lambdas that need it, redact authorization headers and response bodies, and bound upstream timeouts and response sizes.
- Mock mode serves the checked-in bundle through an injected upstream transport only in local development or the explicitly designated synthetic pilot, and retains `demo: true` in BFF responses. Production live mode fails closed on missing config, auth failure, timeout, invalid JSON/schema, or upstream error; it never silently serves mocks. Convert upstream errors to the existing public BFF error envelope without leaking API details.

## User-visible requirements

- Every visible number, status, label, list value, and relationship can be traced to an exact response field or a documented deterministic transform.
- Use authoritative API aggregates for counts and denominators when supplied. Do not derive an exact total from a capped page.
- Preserve `0`, `null`, missing, empty, partial, unavailable, and demo as distinct states.
- Do not infer provider, branch, health, quantum status, key rotation, severity, source association, or relationship meaning from a static catalogue when the API provides an authoritative value.
- Every row action/navigation target uses an ID that the destination BFF route accepts.
- Unsupported backend data is visibly unavailable or the claim/column is removed after product review; it must not appear as an empty live result.

## Contract and mapping inventory

For every rendered element, maintain a mapping row with these columns:

1. Page, component, and visible label.
2. UI request method/path/query and trigger.
3. Owning Lambda/domain and BFF route/projection.
4. Upstream endpoint/property or `fixture-only`/`not available` status.
5. Type, nullability, units, scope, time window, page size, and truncation semantics.
6. Transform/joins and ID domain.
7. Verification evidence and disposition (`verified`, `mismatch`, `unsupported`, `needs API decision`).

After Lambda route assignment, every row must use the correct handler owner. Contract definitions, TypeScript types, fixture examples, and user-facing mapping documentation must agree.

## Current route scope

The initial route inventory must include the current calls below, verifying their implementation and ownership after the Lambda split:

| UI area | Current same-origin route(s) |
| --- | --- |
| Overview | `GET /api/overview` |
| Discovery surface lists | `GET /api/discovery/{code,network,iam,cloud-kms,infrastructure}?limit=&offset=` |
| Discovery scan list | `GET /api/discovery/runs?limit=&offset=` |
| Crypto Graph | `GET /api/graph` |
| Integrations | `GET /api/integrations/sources` |
| Shared auth/access | `GET /api/session`, `GET /api/navigation/access`, `GET /api/config/features` |

Include related inventory, risk, and report endpoints only when an inspected consumer in these four areas calls them. Do not add endpoints merely because the source UI called a similarly named tenant API.

The [live Inventory, Risk, and report spec](SPEC-live-inventory-risk-reports.md) defines the remaining implemented read contracts and details the Discovery field projections.

## Reconciliation priorities

### Overview

- Verify whether the BFF returns each count or metric shown by the UI and whether the source supports it.
- For certificate expiry, use the exact count for the KPI and a bounded certificate list for rows; do not substitute list length for the total.
- Distinguish cryptographic asset count from resource count. Validate the metric definition and denominators for readiness/risk values.
- Mark the migration programme data as unsupported until a migration API exists.

### Discovery

- Verify each surface's list shape, paging, field completeness, and `demo`/partial behavior.
- Map row columns only to current BFF fields with matching semantics. In particular verify code provider/branch/location; network endpoint/certificate data; cloud key spec, rotation, and quantum status.
- Check every row link against the exact asset/observation identifier expected by CryptoBOM detail.
- Do not present IAM, Infrastructure, correlation, connector health, or source operations as live capabilities unless the owning BFF routes and authoritative upstream data exist.
- Label KPI time ranges and quantities only when backed by the upstream query/count semantics.

### Graph

- Verify current `{assets, algorithms, relationships, partial, demo}` contract and its provenance against source graph semantics.
- Preserve asset and algorithm IDs, edge direction, and relation meaning.
- Surface truncation/partial information accurately; do not imply graph-wide results from a bounded response.
- Keep filtering and impact as client-derived only when the full data set is present and the operation is correct; otherwise specify an API query/impact contract before presenting the result as complete.

### Integrations

- Verify connector catalogue fields and source projections (name, connector, enabled state, surface).
- Do not render connection health, last run, errors, credentials, or CRUD controls unless the BFF contract supplies the field/operation and authorization rules.
- Keep credentials write-only if future connector mutation routes are introduced; never return secret values.

## Data/API boundary

- BFF owns authentication/authorization, input validation, upstream response validation, response projection, pagination limits, and stable public error envelopes.
- UI adapters own type-safe parsing and presentation formatting; they do not become a second business-logic or data-joining layer.
- The OpenAPI schema and synthetic response bundle are available. Representative redacted live responses are still needed to verify actual deployed behavior and schema conformance.
- Fixture-only additions must be marked as demo and must not imply upstream availability.
- Changes to existing API response fields must remain backward compatible or be versioned through a documented migration. Current `/api/*` URLs remain unchanged.

## Commands and project structure

- BFF/fixture TypeScript check: `npx tsc -p apps/bff/tsconfig.fixture.json --noEmit`
- BFF test TypeScript check: `npx tsc -p apps/bff/tsconfig.test.json --noEmit`
- BFF tests: `npm run bff:test`
- Browser regression: `npm run test:e2e`
- AWS static/BFF package build: `npm run build:aws`
- UI consumers: `components/analyst/`, `lib/analyst-api.tsx`
- BFF domains: `apps/bff/src/`, `apps/bff/fixture/`
- Fixtures/tests: `apps/bff/test/fixtures/`, `apps/bff/test/`, `e2e/`
- Upstream contract mocks: `apps/bff/test/fixtures/upstream-api-mock-responses.json`
- Mapping references: `docs/ui-data-map-overview-discovery-graph-integrations.md`, `docs/frontend-port-handoff.md`

## Testing strategy

- Contract tests verify method/path ownership, auth and feature gating, query validation, page limits, response schema, projection, and consistent errors.
- Fixture cases cover zero, null/missing, empty, duplicate or unmatched IDs, multiple pages, partial/truncated data, and failed/stale states.
- UI component/browser checks assert request path and query, rendered label/value/status, no false zero on missing data, and valid destination links.
- Use a mapping fixture with known sentinel values so each displayed value can be compared against the exact expected response property and transform.
- Validate every mock against its OpenAPI 200 response schema; compare field-level contracts against redacted live responses before production claims; do not store secrets or personal data in evidence.
- After a domain Lambda split, run route-level checks against each intended handler and ensure the mapping inventory names the new route owner.
- Update the source data map only after evidence is collected; include verification date and keep source API mappings separate from current BFF mappings.

## Boundaries

- **Always:** Cite field paths and provenance; preserve null/zero/empty distinctions; retain demo markers; use API totals for exact counts; keep access checks in the BFF; document unsupported data.
- **Ask first:** Change a user-visible metric definition, remove/relabel a column or KPI, add an upstream operation outside the table above, or change the browser-facing response contract. Automated API-key provisioning and per-user identity linking are deferred.
- **Never:** Guess a data mapping from a similar field name; use a capped list as an exact total; treat a missing value as zero; expose unredacted identity/credentials; imply pilot fixtures are production data.

## Success criteria

- Every visible data point in the four areas has a complete, evidence-backed mapping row.
- Every finding in the source map's defect table is marked fixed, not applicable, unsupported, or blocked with rationale.
- Each route maps to exactly one Lambda owner from the approved architecture spec.
- Contract and browser verification demonstrates correct values, error/empty states, paging, partial data, and navigation for each completed slice.
- The mapping document matches the shipped UI/BFF behavior and identifies all remaining API dependencies.

## Out of scope

- Implementing missing upstream IAM, Infrastructure, correlation, key-rotation, connector-health, or migration APIs without a backend contract.
- Changing the visual design or framework except where a misleading data label/state must be corrected under approved product semantics.
- Treating synthetic pilot data as production customer data.
- Adding page-specific Lambdas; routing follows the approved domain Lambda specification.

## Open questions

- What is the absolute HTTPS origin corresponding to the schema's relative `../` server URL?
- What API origin and workspace-to-secret mapping should the BFF use?
- Can the API owner confirm the OpenAPI bearer scheme name and document it as an alternative to the cookie scheme for tenant endpoints?
- Can representative redacted live responses and the target workspace slug be supplied for final verification?
- Who approves metric definitions for assets/resources, assessed denominators, vulnerability counts, certificate expiry windows, and scan time ranges?
- Which currently visible Discovery columns should be removed versus left unavailable until backend contracts exist?
- What production acceptance thresholds and rollout environment are required for the final live API/browser verification?
