# Plan: Integrate BFF authentication with CipherCtrl-Plane API

## Goal

Connect the hosted BFF to the platform API with a server-side, workspace-scoped credential while preserving Cognito authentication for browser users. The BFF must authorize every browser request independently, select an allowlisted upstream workspace, and call the API using a least-privilege API key.

**Status:** In progress. The protected Overview path and API OpenAPI workspace-key scheme are implemented; remaining data domains and API contract verification are pending.

**Completion plan:** [BFF to Platform API integration completion plan](plan-platform-api-integration-completion.md) contains the ordered remaining work, acceptance criteria, and external blockers.

## Repository analysis

The API project at `G:\Cipherctrl\Harpreet\CipherCtrl-Plane\services\platform-api` already has two distinct authentication flows:

1. **Human browser session:** `POST /v1/auth/login` accepts workspace, username, and password; successful login sets an `HttpOnly` `cc_session` cookie and returns identity fields (`username`, `display_name`, `role`, `workspace`). The default session TTL is 12 hours. `Secure` is configuration-controlled and defaults to false. `/v1/auth/me` returns the same identity shape without a session-expiry timestamp.
2. **Workspace machine key:** an API administrator can create a key with `POST /v1/workspaces/{workspace}/api-keys`. Keys are restricted to `reader` or `analyst`, may expire within 1–365 days, and are returned only once. The API stores key hashes, checks expiry/revocation/role/workspace on requests, and accepts `Authorization: Bearer cck_<workspace>.<secret>` on tenant routes. Rotate invalidates the old key immediately; revoke disables it immediately.

The second flow fits BFF-to-API calls. The BFF should not log in using a human API account or forward the API `cc_session` cookie. A focused platform API client is now configured for the Overview Lambda; the general `BFF_UPSTREAM_ORIGIN` option remains unsupported until remaining domains are wired.

There was an API contract documentation gap: the code accepts workspace API keys, but the supplied OpenAPI described the cookie scheme and an HTTP bearer scheme for connector agents without clearly describing workspace-key authentication as an alternative on tenant read operations. The generated OpenAPI change is now applied in the sibling `CipherCtrl-Plane` repository; runtime authentication behavior is unchanged.

## Required changes

### Platform API contract (API repository change)

- **Implemented in `platform-api/app/main.py`:** Add a distinct OpenAPI HTTP bearer security scheme for workspace API keys, with the `cck_<workspace>.<secret>` format and role/workspace scope described. The connector-agent bearer scheme remains distinct.
- **Implemented in `platform-api/app/main.py`:** Tenant operations declare cookie-session **or** workspace-key authentication as alternatives (separate entries in the OpenAPI `security` array). Admin-only key create/list/rotate/revoke operations remain session-only.
- **Implemented in `platform-api/tests/test_docs.py`:** Add API documentation contract checks covering the scheme and its operation scope, admin cookie-only key management, connector-agent separation, and tenant-only publication.
- **Pending:** Run the focused API documentation tests in an environment with the API development dependencies installed.
- No API runtime login changes are required for the BFF integration: do not add `/auth/login` password use, a `session_expires_at` response attribute, or API cookie forwarding to this plan. Consider `COOKIE_SECURE=true` separately for production human browser sessions.

### BFF changes (this app)

- **Implemented for Overview:** The platform API client uses an absolute HTTPS origin, bounded timeout/response size, response validation, safe error translation, and redacted authorization headers. Extend its calls and projections to the remaining domains.
- Allowlist a mapping from the authenticated BFF session or deployment configuration to the API workspace slug and corresponding Secrets Manager secret. Never trust a client-provided workspace slug for upstream routing.
- Fetch the complete workspace API key server-side and send `Authorization: Bearer <key>` only to the configured API origin. Do not forward Cognito cookies/tokens, API human-session cookies, or client secrets.
- Use a `reader` key for current read-only Overview, Discovery, Graph, and Integrations operations. Keep API key material out of browser responses, logs, fixtures, and error messages.
- Separate explicit mock and live modes. Mock mode uses schema-shaped fixtures; live mode fails closed for missing configuration, API auth failures, timeouts, invalid responses, and upstream errors. Live mode must never silently fall back to fixtures.
- Keep BFF Cognito session and subject-allowlist checks on every request; upstream API-key authentication does not replace browser authorization.

### AWS deployment changes

- **Implemented for Overview:** Add per-environment API origin and workspace-to-secret configuration to the deployment template/instructions. Keep origin and key secret configuration separate. Extend configuration to each domain only when its live adapter is ready.
- Grant `secretsmanager:GetSecretValue` only to domain data Lambdas that make upstream calls, scoped to the exact key secret(s). Do not give the secret to the Auth Lambda or frontend bucket/distribution.
- Ensure Lambda networking can reach the API over HTTPS. If the API is private, specify the required VPC/network route and DNS/TLS configuration before deployment.
- Document deployment prerequisites, mock/live selection, secret creation, and credential rotation. Never place raw keys in SAM parameters, CloudFormation outputs, build artifacts, or command history.

## Implementation sequence

1. **Confirm environment mapping:** identify the HTTPS API origin and exact API workspace slug for each BFF tenant. Confirm the API OpenAPI document is the source of truth and align its proposed scheme name with the API owner.
2. **Update API OpenAPI/docs:** make workspace API-key bearer auth explicit on the supported tenant operations and keep admin key management session-only. Add API-side documentation contract checks.
3. **Provision a key manually:** using an API administrator's authenticated session, create a uniquely named BFF `reader` key for the target workspace with a finite expiry (recommended 90–180 days, maximum 365). The API returns the secret once; store the complete key in Secrets Manager. Do not automate key creation or connect Cognito subjects to API users in this phase.
4. **Implement BFF upstream transport:** a focused client now validates HTTPS origin/workspace configuration, retrieves the key from Secrets Manager, sends bounded requests, and rejects oversized/invalid JSON responses. It is wired to Overview with a limited projection; extend validation and projection as each domain is integrated.
5. **Wire read domains:** remaining Discovery, Graph, Integrations, inventory, and report upstream calls are pending according to [the UI/BFF/API mapping spec](../spec/SPEC-ui-bff-data-mapping.md). Retain current public `/api/*` contracts where possible and document approved changes.
6. **Update SAM/IAM/deployment docs:** Overview now accepts non-secret origin/workspace mapping parameters and has exact secret read permission; deployment instructions document secret preparation and live mode. Add the same narrowly scoped configuration to each data Lambda only as that domain is wired, then confirm API reachability from Lambda.
7. **Verify and deploy:** validation/build/runtime checks and a non-production deployment remain pending. Verify mock/live selection, API key scope, authorization, upstream projections, failure behavior, and CloudWatch redaction before enabling production live mode.

## Credential lifecycle

- Use a distinct API key per configured workspace and preferably per environment. Give each key a unique BFF-specific name and finite expiry.
- For no-outage rotation, create a **second key** with a new name while the current key remains valid, put the new full key in Secrets Manager, verify BFF calls, then revoke the old key. Do not use the API's immediate rotate operation for a no-outage deployment because it invalidates the previous secret immediately.
- On suspected exposure, revoke the key promptly, replace the secret, and verify affected BFF domains recover. Alert/diagnose `401` and `403` failures without logging credentials.

## Acceptance criteria

- Each live upstream call uses the mapped workspace API key and the API workspace in its path matches the key's workspace.
- An API `reader` key can read only the intended tenant data and cannot access admin key-management operations or writes.
- A browser request without a valid BFF Cognito session/allowlist authorization is rejected even when upstream API credentials are configured.
- No API key, Cognito credential, or API cookie appears in browser payloads, logs, errors, or build outputs.
- Live mode does not serve mock data when credentials/config are missing or the API is unavailable; mock mode remains explicitly marked synthetic/demo.
- Key rotation succeeds with the documented overlapping-key procedure; revocation is reflected by the BFF as a safe upstream authorization error.
- API OpenAPI documents workspace bearer auth distinctly from connector-agent auth and from the human cookie session, with the intended route-level alternatives.

## Open decisions and dependencies

- Absolute HTTPS API origin for each environment; the supplied OpenAPI server is relative (`../`).
- API workspace slug(s) and the deployment mapping between each BFF tenant and each Secrets Manager key ARN/name.
- API owner agreement on the distinct OpenAPI scheme name and tenant-operation scope.
- Whether API network access is public HTTPS or requires VPC connectivity.
- Key expiry/rotation ownership and operational alerting interval.
- Redacted live response samples for verifying runtime conformance to the schema-shaped mocks.

## Out of scope

- Automatic workspace API-key provisioning or rotation.
- Per-user Cognito-subject to platform-API user linking.
- Changing the API's human `/auth/login` response shape or adding `session_expires_at` for this BFF integration.
- Changing the frontend authentication provider from Cognito or exposing upstream credentials to the browser.
