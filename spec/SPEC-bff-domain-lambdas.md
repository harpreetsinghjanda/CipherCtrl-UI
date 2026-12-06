# Spec: BFF Domain Lambdas — V1

**Status:** Approved by user on 2026-11-29; upstream API wiring added to implementation scope  
**Capability:** `bff-domain-lambdas`  
**Date:** 2026-11-29

## Objective

Replace the single catch-all hosted BFF Lambda with a small set of domain-oriented Lambda handlers. Keep the browser's same-origin `/api/*` URLs, CloudFront distribution, and API Gateway HTTP API as the public entry point. The split should provide meaningful separation of permissions, failure/scale boundaries, and operational ownership without creating a function for every UI page.

Users should see the same authentication, authorization, response contracts, and error behavior across all API domains. Each domain function must be able to validate the shared session and the Cognito-subject allowlist.

## Current route ownership

The following route grouping is implemented in `infra/hosted-pilot.template.yaml`; the upstream operation mapping is defined in [the data-mapping spec](SPEC-ui-bff-data-mapping.md). Each public method/path pair maps to exactly one API Gateway integration.

| Domain function | Proposed routes |
| --- | --- |
| `AuthFunction` | `/api/auth/*`, `/api/session`, `/api/navigation/access`, `/api/config/features`, `/api/healthz` |
| `OverviewFunction` | `/api/overview` |
| `DiscoveryFunction` | `/api/discovery/*` |
| `InventoryFunction` | `/api/assets`, `/api/assets/{assetId}`, `/api/reports/*` |
| `AnalysisFunction` | `/api/graph`, `/api/risk`, `/api/risk/applications` |
| `IntegrationsFunction` | `/api/integrations/*` |

The implementation may merge small domains if route ownership, dependencies, and permissions do not justify separate functions. It must not split one route across functions or create a separate function solely because a UI page is separate. Routes not implemented by the current BFF must not be created as placeholders by this migration.

## Runtime and architecture

- Keep CloudFront `/api/*` routed to the existing API Gateway HTTP API origin. API Gateway dispatches specific routes to the owning Lambda.
- Each Lambda owns its Fastify app/handler entry point and only registers its domain routes plus the shared authentication/session components it needs.
- Extract shared code for origin-header validation, request IDs, safe error envelopes, session reads, subject allowlist checks, and common response headers. Domain functions must use the same version of that shared policy; do not fork security checks.
- Keep Cognito code exchange/callback handling in `AuthFunction`. Domain functions must not receive the Cognito client secret or call Cognito unless a documented operation requires it.
- Share the existing DynamoDB auth table. Auth/session routes need transaction/session create, read, update, and revoke operations. Protected domain routes need only the session read/touch operations they call. Scope each execution role to the specific table and operations needed.
- Data-domain Lambdas call the CipherCtrl-Plane API server-to-server through a shared typed client. Keep the browser's `/api/*` contracts stable; adapt and validate upstream responses in the BFF instead of proxying raw upstream bodies. API endpoint ownership and the expected projection are listed in [the UI/BFF/API data-mapping spec](SPEC-ui-bff-data-mapping.md).
- The supplied API contract is OpenAPI 3.1.0, API version 0.1.0. Its server URL is relative (`../`), so deployment must provide an absolute HTTPS API origin through configuration; never derive an upstream host from a request or user input. Data endpoints are workspace-scoped under `/v1/workspaces/{workspace}/...`.
- The platform API already accepts manually created workspace API keys as `Authorization: Bearer cck_<workspace>.<secret>`. Keys can be limited to `reader` or `analyst`, optionally expire in 1–365 days, are shown only once, are stored hashed by the API, and can be rotated or revoked. Phase 1 uses a manually provisioned `reader` key per configured workspace; no automatic key/user provisioning or Cognito-to-API user linking is included. The API code already enforces key expiry, revocation, role, and workspace-path matching.
- The supplied OpenAPI currently documents the `cc_session` cookie but does not document the implemented workspace API-key bearer alternative; its existing bearer scheme describes connector-agent tokens. Update the API contract to declare a distinct workspace API-key bearer scheme and document the cookie and workspace-key options as alternatives on tenant routes. Keep the connector-agent bearer scheme separate. API key management remains admin-only and human-session authenticated.
- BFF browser authentication remains Cognito plus the BFF DynamoDB session/subject allowlist. Never forward the browser's Cognito cookie/token or the API's human `cc_session` cookie to data endpoints. The BFF resolves the API workspace from validated server-side session/configuration, then sends the matching workspace API key.
- Store each manually configured API key in Secrets Manager. Grant only data Lambdas that need the key `GetSecretValue` on its specific secret. Keep the API origin separate from the secret. Fail closed when live mode is selected and required configuration is missing; never silently fall back to mock data.
- The schema-shaped examples in [`upstream-api-mock-responses.json`](../apps/bff/test/fixtures/upstream-api-mock-responses.json) are synthetic. An injected mock transport may supply them in local development and the explicitly designated synthetic pilot; all resulting UI data stays marked `demo`. Production must select live mode explicitly, fail closed on missing configuration, and never fall back to mocks. Do not create a public `/v1/*` proxy or expose mock routes in the hosted stack.
- Every function must validate the CloudFront origin header before serving a request. Direct requests to the API Gateway URL without the expected secret must fail closed. Do not log cookie values, credentials, request bodies, access tokens, or secret headers.
- Preserve request correlation IDs and the current public error envelope across function boundaries. Include route, status, duration, and correlation ID in structured logs.
- Package common modules consistently across functions. Prefer a versioned workspace package or a carefully managed Lambda layer only if it reduces drift without making local and SAM builds fragile.
- Use the existing Lambda runtime and dependencies only after confirming cold-start compatibility. The current `NODE_OPTIONS=--experimental-require-module` workaround is a production release blocker tracked in `tasks/backlog.md`; this spec does not make the workaround a permanent architecture requirement.

## Migration and rollback

1. Inventory all registered method/path pairs and record the existing owner, authorization policy, response shape, fixture mode, and runtime dependencies.
2. Implement domain entry points and API Gateway integrations while retaining `PilotBff` as a rollback target.
3. Validate every route against its contract and confirm shared session behavior across functions using a session created by `AuthFunction`.
4. Update API Gateway integrations to the domain functions without changing public URLs. Deploy and verify the stack; monitor per-function errors and latency.
5. Keep the old Lambda deployed but unreferenced until the new routes pass the defined verification window. Roll back by restoring the prior API Gateway integrations and CloudFormation/template version.
6. Remove `PilotBff` only after explicit cutover acceptance and rollback expiry.

Upstream wiring is a separate step within the domain cutover. The Overview Lambda now has an opt-in live path using the typed platform API client and a manually stored reader key; other domain lambdas remain synthetic until their projections are implemented. Extend live mode only after API origin and workspace mapping are configured and the API OpenAPI contract documents workspace API-key bearer auth. API cookie-login/`Me.session_expires_at` changes are not required for this BFF integration. A live API failure returns a safe BFF error and never changes the response source to fixtures.

Do not use a breaking `/api` prefix change, a new public hostname, or an unreviewed data/session migration as part of this work.

## Commands and project structure

- Build the hosted artifacts: `npm run build:aws`
- Build only the BFF package for local packaging checks: `npm run build:aws -- -BffOnly`
- Deploy through the existing script: `.\infra\deploy-aws.ps1 @deployment` in Windows PowerShell, after the Cognito settings and profile are prepared.
- Infrastructure: `infra/hosted-pilot.template.yaml`, `infra/build-aws.ps1`, `infra/deploy-aws.ps1`
- BFF routes and shared runtime: `apps/bff/src/`, `apps/bff/fixture/`
- BFF tests and fixtures: `apps/bff/test/`

Do not change the frontend framework or its same-origin API client as part of this spec.

## Testing strategy

- Unit/contract: each method/path resolves to one intended handler; shared auth rejects absent, expired, disallowed-subject, and invalid-origin requests; response/error shapes remain stable.
- Integration: API Gateway route mapping reaches each Lambda; all domain functions can read/touch a session created by the auth function; logout revokes the shared session; denied feature flags remain denied.
- IAM: assert each function's role contains only required DynamoDB/Cognito/Secrets Manager actions and resources. Confirm non-auth functions do not receive the Cognito client secret and only upstream data domains can retrieve the API credential secret.
- Runtime: cold-start every function under the configured Lambda runtime, exercise a representative route, and confirm no experimental Node flag is needed before production release.
- Deployment: build from a clean checkout, deploy the route cutover, inspect CloudFormation changes, verify CloudFront `/api/*` behavior, and exercise the documented rollback.
- Observability: confirm logs carry correlation ID, route, status, and duration and redact credentials, cookies, tokens, and secrets.

## Boundaries

- **Always:** Keep `/api/*` paths stable; preserve shared auth/session policy and error contracts; use least-privilege IAM; keep fixture/demo data marked; retain a rollback path through cutover.
- **Ask first:** Add a new API route/domain, change session storage/schema, add Lambda layers or dependencies, change public URLs, or remove the old Lambda before cutover acceptance.
- **Never:** Duplicate or weaken allowlist/session/origin checks; expose Secrets Manager values to the browser; log credentials; route an operation to multiple owners; treat the experimental Node option as production-ready.

## Success criteria

- Every currently implemented BFF route has exactly one documented API Gateway/Lambda owner.
- Auth, session, feature permissions, and subject allowlist behave consistently regardless of which domain Lambda handles a request.
- Public request/response contracts and browser URLs remain compatible.
- Each function has a least-privilege execution role and independent logs/metrics.
- The stack can be rolled back to the existing catch-all integration until the cutover is accepted.
- A clean build and deployed route-level verification pass; production release does not rely on `--experimental-require-module`.

## Out of scope

- Implementing new IAM/Infrastructure data, correlation actions, source CRUD, or provider integrations.
- Changing the frontend framework, public host, or browser route structure.
- Changing Cognito user lifecycle or the DynamoDB session schema.
- Productionizing the current synthetic pilot data.

## Open questions

- Is the proposed six-function grouping justified, or should Overview and Discovery or Graph and Risk be combined after dependency and traffic review?
- What is the absolute HTTPS origin for the relative OpenAPI server URL?
- Confirm the OpenAPI name/description for the workspace API-key bearer scheme and its OR relationship with browser cookie authentication.
- What API origin and workspace-to-secret mapping should the hosted BFF use?
- What minimum verification window and metrics must be met before deleting `PilotBff`?
- Which API Gateway integration and IAM changes require a staged/manual production approval in the target AWS account?

