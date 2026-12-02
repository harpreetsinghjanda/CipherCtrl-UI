# Spec: Document workspace API-key authentication in OpenAPI

**Status:** OpenAPI implementation and contract assertions applied; execution remains pending  
**Scope:** CipherCtrl-Plane FastAPI generated OpenAPI contract and documentation contract checks

## Objective

Make the platform API OpenAPI documents accurately describe the workspace API-key bearer authentication already accepted by the API runtime. This is a documentation and contract change; authentication implementation and authorization behavior must remain unchanged.

## Existing behavior

- Human users authenticate using the `cc_session` cookie set by `POST /v1/auth/login`.
- Workspace API keys use the format `cck_<workspace>.<secret>` in `Authorization: Bearer <key>`. The API validates key hash, active/revoked state, expiry, role, and path workspace agreement.
- Connector agents use a separate bearer token scheme for `/internal` operations.
- Workspace key administration (create, list, rotate, revoke) requires an administrator's human session. Workspace API keys cannot be assigned the `admin` role.
- Current generated OpenAPI exposes the cookie and connector-agent bearer schemes but does not clearly document the workspace-key bearer option or its alternative relationship to the cookie.

## Required changes

1. Add a distinct OpenAPI HTTP bearer security scheme named `WorkspaceApiKey` (or an API-owner-approved equivalent). Describe the exact `cck_<workspace>.<secret>` format, workspace binding, permitted `reader`/`analyst` roles, expiry/revocation behavior, and one-time secret presentation. Keep the existing connector-agent scheme distinct.
2. For workspace operations that accept a reader or analyst authorization, document cookie session **or** workspace API key. In OpenAPI this is two alternative security requirement objects, not one object requiring both credentials:

   ```json
   "security": [
     { "APIKeyCookie": [] },
     { "WorkspaceApiKey": [] }
   ]
   ```

3. Keep workspace API-key create/list/rotate/revoke endpoints administrator-only and cookie-session authenticated. Do not list `WorkspaceApiKey` as an option on those operations.
4. Preserve connector-agent-only authentication for `/internal` endpoints and leave the platform-administration API's own auth unchanged.
5. Apply the change to the whole, tenant-scoped, and Swagger-generated OpenAPI documents through the existing schema generation path so each served document agrees.
6. Add contract checks proving the scheme definition, the OR relationship on representative tenant read operations, cookie-only security on admin key-management operations, and separation from the connector-agent bearer scheme.

## Non-goals

- Do not change runtime API key parsing, hashing, issuance, expiry, role enforcement, workspace checks, audit logging, or CSRF handling.
- Do not permit workspace API keys to create, list, rotate, or revoke API keys.
- Do not change the API human login response or add a `session_expires_at` field.
- Do not merge connector-agent bearer tokens with workspace API keys.
- Do not change response schemas, API paths, or UI/BFF contracts.

## Acceptance criteria

- A tenant reader operation documents `APIKeyCookie` and `WorkspaceApiKey` as separate alternatives.
- A workspace operation requiring analyst access documents the same alternatives and its role restriction remains described by the existing API contract.
- API-key create/list/rotate/revoke operations document only the human cookie scheme and remain runtime admin-only.
- `/internal` operations retain their connector-agent bearer scheme without gaining `WorkspaceApiKey`.
- Whole and tenant OpenAPI documents include the workspace scheme; platform-only OpenAPI remains unchanged and contains no tenant routes.
- Runtime behavior is unchanged.

## Implementation order

1. Update the generated OpenAPI scheme and operation security annotations/post-processing.
2. Extend API documentation contract checks.
3. Run the focused docs checks and relevant API test suite before merging.

## Implementation note

The generated OpenAPI in `app/main.py` now adds `WorkspaceApiKey` and declares it as an alternative to `cc_session` for non-admin workspace operations. Admin operations remain cookie-only, and the platform-admin schema filters out the tenant key scheme. Contract assertions were added to `tests/test_docs.py`; execution is pending because pytest is not installed in the available Python environment.

## Related specification

- [BFF and API authentication flow](SPEC-authentication-flow.md)
