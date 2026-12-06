# Project backlog

## Production readiness

- [ ] **Replace the temporary Lambda `require(ESM)` workaround before production release**
  - **Priority:** Release blocker
  - **Context:** The hosted BFF currently sets `NODE_OPTIONS=--experimental-require-module` because `light-my-request@6.8.1` calls CommonJS `require()` on ESM-only `cookie@2.0.2`. AWS Lambda disables this Node option by default and warns that functions enabling it are not eligible for the Lambda service-level agreement or AWS Support.
  - **Work:** Upgrade or replace the Fastify/light-my-request dependency chain with a version that works on the supported Lambda Node runtime without experimental flags. Regenerate and commit `infra/bff-package/package-lock.json`, remove `NODE_OPTIONS` from `infra/hosted-pilot.template.yaml`, and document the supported runtime/dependency versions.
  - **Acceptance:** A clean AWS build packages the updated lockfile; the Lambda initializes with default runtime options; deployed sign-in, session reads, cookie handling, and sign-out work; and the Lambda template has no experimental `require(ESM)` flag.

## Data contracts

- [ ] **Verify and align Overview, Discovery, Graph, and Integrations data mappings across UI, BFF, and APIs**
  - **Plan:** [UI/BFF/API data-mapping verification plan](plan-ui-bff-api-data-mapping.md)
  - **Implementation plan:** [BFF to Platform API integration completion plan](plan-platform-api-integration-completion.md)
  - **Specs:** [BFF domain Lambdas](../spec/SPEC-bff-domain-lambdas.md) · [UI/BFF/API data mapping](../spec/SPEC-ui-bff-data-mapping.md)
  - **Scope:** Reconcile the source UI data map with current `/api/*` BFF contracts, decide domain Lambda boundaries, trace each visible field end to end, correct supported mappings, and identify missing backend capabilities without presenting fixture data as live data.
  - **Progress:** Implemented the six-domain Lambda route split, retained `PilotBff` as the unrouted rollback target, documented the current port's fixture-backed contracts, and made unsupported Discovery table values explicit. See the [current port mapping](../docs/ui-data-map-overview-discovery-graph-integrations.md#8-current-nextjs-port-ui--bff--available-data).
  - **Progress:** OpenAPI 3.1.0 contract and route-to-domain mapping documented; 16 schema-shaped read-response examples were added and validated against their declared response schemas. Specs now define the upstream auth/workspace boundary and projections into current BFF routes.
  - **Implemented:** Cognito-backed BFF sessions remain the browser auth boundary; Overview, Discovery runs, Graph, and Integrations support opt-in read-only Platform API adapters using a `reader` workspace key fetched from Secrets Manager. Those Lambda domains receive exact-secret IAM; live failures do not fall back to fixtures, and unmapped Discovery tabs fail closed.
  - **Implemented:** Live Discovery Code, Network, and Cloud & KMS, Inventory list and detail, Risk list and factors, and both report downloads. See the [remaining read contracts](../spec/SPEC-live-inventory-risk-reports.md).
  - **Remaining:** Run Platform API OpenAPI tests, obtain populated representative data for browser verification, and complete non-production AWS acceptance with an HTTPS origin and scoped workspace key. IAM, Infrastructure, and other unavailable UI fields need authoritative API contracts. Automatic key provisioning and per-user Cognito-to-API identity linking remain deferred.
  - **Acceptance:** Every API route maps to one selected handler with shared session policy and least-privilege permissions; every visible data point is traced to an authoritative API/BFF field or marked UI-only/unavailable; incorrect labels, counts, joins, and links are corrected; remaining API dependencies are recorded; Lambda routing, contract, and browser verification pass.
