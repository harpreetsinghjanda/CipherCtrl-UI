# Spec: Browser and upstream resource authentication flow

**Status:** Partially implemented; remaining route coverage and API contract work outstanding  
**Date:** 2026-11-30  
**Scope:** UI login, BFF session, and BFF-to-platform-API authentication

## Objective

Specify how an analyst signs in, how the UI calls a protected BFF resource, and how the BFF retrieves that resource from the platform API. Authentication from the browser to the BFF and authentication from the BFF to the API are separate trust boundaries with separate credentials.

## Components and credentials

| Boundary | Mechanism | Credential storage and use |
| --- | --- | --- |
| User → Cognito | Cognito Hosted UI authorization-code flow | User enters credentials at Cognito; the UI does not receive the platform API key. |
| Browser → BFF | Opaque BFF session cookie backed by DynamoDB | Cookie is `HttpOnly`, `Secure` in deployed HTTPS environments, and `SameSite=Lax`; browser sends it automatically to same-origin `/api/*` routes. Session state and expiry are stored server-side. |
| BFF → platform API | Workspace API key using `Authorization: Bearer cck_<workspace>.<secret>` | BFF retrieves the key from AWS Secrets Manager and sends it only to the configured API HTTPS origin. The API stores a hash and checks key status, role, expiry, and workspace. |

The API's human `cc_session` cookie login is a distinct API user flow and is not used by the BFF. Cognito tokens, Cognito client secrets, BFF session cookies, and the API's human session cookie must never be forwarded as upstream API credentials.

## Login and session establishment

1. The user selects **Sign in** in the UI and is redirected to the configured Cognito Hosted UI authorization endpoint.
2. Cognito authenticates the user and redirects to the BFF callback with an authorization code and state.
3. `AuthFunction` validates state and exchanges the one-time code with Cognito using its server-side client configuration. The callback validates the returned identity/token claims and the configured Cognito-subject allowlist.
4. If authentication or allowlist validation fails, the BFF does not establish a session and returns/redirects to a safe sign-in failure state. It does not disclose whether a particular account exists.
5. If valid, `AuthFunction` creates a server-side session record in DynamoDB, including the subject and expiry, and sets the opaque BFF session cookie. The cookie contains no API key and should not expose raw Cognito tokens.
6. The browser returns to the application. UI session/bootstrap calls use the cookie to obtain the BFF's permitted user/session view.

## Protected resource request

Example: `GET /api/overview`.

1. The UI requests a same-origin `/api/*` route. The browser automatically includes the BFF session cookie.
2. API Gateway dispatches the route to its owning domain Lambda. The domain handler applies common origin/request checks and reads the shared DynamoDB session.
3. The BFF rejects the request if the cookie is absent, malformed, expired, revoked, or not associated with an allowed Cognito subject. Feature/role authorization for that operation is checked before making any upstream request.
4. The BFF resolves the API workspace slug and Secrets Manager key reference from trusted server-side configuration/session mapping. It must not use an arbitrary workspace supplied by the browser.
5. The domain Lambda retrieves the configured workspace API key from Secrets Manager, then calls the API over HTTPS with `Authorization: Bearer <full-workspace-key>` and a path containing the same workspace slug embedded in that key.
6. The platform API validates key format, hash, active/revoked state, expiry, role, and workspace/path match. A `reader` key is used for this read-only integration. The API returns the requested tenant data only when authorized.
7. The BFF validates the upstream response, projects it into the stable UI-facing BFF response contract, strips fields that should not reach the browser, and returns a safe response.
8. The UI renders the BFF response. It never sees the upstream key or needs to call the platform API directly.

## Logout and expiry

- Logout calls the BFF logout route. The BFF revokes/deletes the server-side session and expires the BFF cookie.
- Expired or revoked BFF sessions are rejected on the next protected request even if the browser still has a stale cookie.
- API key expiry or revocation is independently enforced by the platform API. BFF upstream `401`/`403` responses are converted to a safe error and logged without credentials.
- Rotating a workspace API key is an operational process. For planned rotation, create a second key, update Secrets Manager, verify a successful upstream call, then revoke the old key. The API's immediate rotate operation invalidates the prior value and is not the no-downtime rotation path.

## Authorization and workspace binding

- Cognito authentication alone does not grant access: the BFF subject allowlist, session validity, and operation-level authorization remain required.
- The API workspace key is a service credential representing the BFF integration for one workspace, not the individual signed-in user. Per-user Cognito-to-API identity linking is not included.
- Workspace mapping must be explicit, server-side, and allowlisted. The workspace slug in the API path must match the workspace encoded in the key. Requests cannot choose another tenant by changing a URL or query parameter.
- Workspace API keys are read-only `reader` keys for current data retrieval. Admin key management and write APIs are not authorized through this BFF key.
- The BFF must reject before upstream access when browser authentication or BFF authorization fails.

## Failure behavior

| Failure | Expected behavior |
| --- | --- |
| Cognito error, invalid callback state/code, or subject not allowlisted | Do not create a session; show a generic safe sign-in failure. |
| Missing, expired, or revoked BFF session | Return the established unauthenticated BFF response; do not call the platform API. |
| BFF operation/feature authorization denied | Return the established forbidden response; do not call the platform API. |
| Missing workspace/API origin/key configuration in live mode | Fail closed with a safe service-configuration error; do not use fixtures. |
| API key invalid, expired, revoked, wrong role, or workspace mismatch | Return a safe upstream authorization error; do not disclose the key or raw API response. |
| Upstream timeout, network failure, invalid JSON/schema, or API error | Return the stable BFF error envelope; bound retries/timeouts and never fall back to mock data in live mode. |
| Explicit mock mode | Serve only designated synthetic schema-shaped fixtures and preserve demo markers. |

## Security requirements

- Configure the BFF session cookie with `HttpOnly`, `Secure` in HTTPS deployments, `SameSite=Lax`, narrow appropriate path/domain, and an explicit bounded lifetime. Store session validity/expiry server-side and use CSRF/origin protections for state-changing BFF requests.
- Keep Cognito client secrets in Secrets Manager or the existing protected deployment configuration; only the auth function receives the permissions it needs.
- Keep workspace API keys in Secrets Manager; grant only data Lambdas that call the API access to their exact secret ARNs. Do not place keys in frontend assets, CloudFormation outputs, build artifacts, or logs.
- Restrict the upstream client to the configured HTTPS API origin; do not accept a URL from the browser or allow redirects to forward authorization headers to another host.
- Redact `Cookie`, `Set-Cookie`, `Authorization`, Cognito tokens, and secret values from logs/errors. Avoid logging full upstream bodies where they may contain sensitive data.
- Apply request/response timeouts, bounded response sizes, schema validation, and safe upstream error mapping.

## API contract changes

- The platform API already accepts workspace keys in code. Its OpenAPI contract must add a distinct workspace API-key bearer scheme, separate from connector-agent bearer auth.
- Declare workspace-key auth as an alternative to `APIKeyCookie` only on supported tenant data operations. Keep key create/list/rotate/revoke endpoints admin-only under the human API session.
- No API `/auth/login` change or `session_expires_at` field is needed for the BFF-to-API service-key flow. Set the API's `COOKIE_SECURE=true` for production users of its separate human cookie login.

## Implementation acceptance criteria

- Successful Cognito login creates one DynamoDB-backed BFF session and sets the documented cookie; invalid login or allowlist cases do not create a usable session.
- A protected resource request without a valid BFF session is rejected before any upstream request occurs.
- A valid protected request calls the configured tenant API with the matching Secrets Manager key, and API workspace path/key scopes match.
- The API sees the BFF workspace key, not the individual user's Cognito token or the API's human cookie session.
- Browser responses, static assets, and logs contain no upstream key or token.
- Logout, session expiry, API key expiry, and API key revocation each take effect at their respective boundary.
- Mock/live selection is explicit; live failures never return successful fixture data.
- OpenAPI documents the workspace bearer flow accurately and separately from the human cookie and connector-agent schemes.

## Related specifications

- [BFF domain Lambda boundaries](SPEC-bff-domain-lambdas.md)
- [UI/BFF/API data mapping](SPEC-ui-bff-data-mapping.md)
- [Platform API auth integration plan](../tasks/plan-bff-auth-integration-platform-api.md)

## Implementation status

- Cognito authorization-code callback, subject allowlisting, DynamoDB-backed BFF sessions, session validation, and logout existed before this implementation.
- The protected Overview route now supports opt-in live retrieval from `GET /v1/workspaces/{workspace}/reports/overview`. The BFF validates the browser session first, obtains the matching workspace API key from Secrets Manager, sends the bearer header only to the configured HTTPS origin, validates the required overview fields, and returns a limited UI projection.
- AWS deployment parameters and narrowly scoped `secretsmanager:GetSecretValue` permission are defined for the Overview Lambda. Mock mode remains the default.
- The local Cognito pilot can opt into live Overview against a loopback HTTP API origin such as `http://localhost:8000`; HTTP is rejected outside local development and AWS Lambda remains HTTPS-only.
- The remaining Discovery, Graph, Integrations, inventory, and report routes still use the existing pilot/mock data source. Their upstream mappings and live projections are not implemented by this increment. The API OpenAPI generator now documents the workspace-key bearer alternative on non-admin tenant operations while keeping admin key-management endpoints cookie-only. API contract assertions are added; execution remains pending because pytest is unavailable in the current environment.
