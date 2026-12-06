# Plan: Complete BFF to Platform API integration

## Goal

Complete the live, authenticated data path from the existing UI through the domain BFF Lambdas to CipherCtrl-Plane. Preserve the Cognito-backed BFF session boundary, use a least-privilege workspace API key for upstream calls, and ensure every live UI value is supported by a documented API field and a verified BFF projection.

**Status:** Supported live read routes are implemented. The local API advertises bearer auth, and an in-process BFF probe using the local reader key returned `200` for Overview, Graph, Discovery runs and supported asset tabs, Integrations, Inventory list, Risk list, and both reports. The local workspace was empty for detail probes, so those paths were exercised with contract-shaped responses. Populated browser and deployed AWS verification remain open. See the [live read contracts](../spec/SPEC-live-inventory-risk-reports.md).

## Current state

- API Gateway routes are divided across Auth, Overview, Discovery, Inventory, Analysis, and Integrations Lambdas. `PilotBff` remains the unrouted rollback target.
- Cognito authorization-code login, subject allowlisting, and DynamoDB-backed BFF sessions are implemented.
- Overview can opt into `GET /v1/workspaces/{workspace}/reports/overview` using a manually created workspace `reader` key read from Secrets Manager. It projects the visible aggregates, quantum status rows, algorithms, and expiring certificate rows through explicit field transforms.
- Discovery runs can opt into `GET /v1/workspaces/{workspace}/runs`, with bounded pagination and a safe BFF field projection. Code, Network, and Cloud & KMS use live adapters. IAM and Infrastructure fail closed in live mode.
- Graph can opt into `/graph`, retaining directed asset-to-algorithm `uses` relations and upstream truncation. Integrations can opt into `/connectors` and `/sources`; the BFF strips source config and credential metadata.
- Inventory, Risk, and both report downloads use live adapters with Cognito session and feature gates.
- The API source was updated to document `WorkspaceApiKey` as an alternative to the `cc_session` cookie on non-admin workspace operations. The running local OpenAPI now advertises `WorkspaceApiKey` on workspace reads. The focused API docs test run remains open.
- The BFF local Cognito pilot permits this HTTP loopback origin for live API reads; hosted Lambda configuration still requires HTTPS.
- Automatic API-key provisioning and Cognito-user to API-user identity linking remain out of scope.

## Work plan

### 1. Complete API contract verification

**Work**

- Run the focused API docs test file `tests/test_docs.py` in the Platform API environment with its development dependencies installed.
- Fix any mismatch between generated whole/tenant/platform OpenAPI documents and the contract assertions.
- Confirm the tested contract includes cookie-or-workspace-key alternatives on tenant reads, cookie-only API-key management, distinct connector-agent bearer auth, and no tenant key scheme in the platform-admin schema.
- Record the API commit/revision and test result in the integration evidence.

**Acceptance:** Focused docs tests pass and the generated `/v1/openapi.json`, `?scope=tenant`, and `/v1/platform/openapi.json` match the approved spec. No API runtime auth behavior changes are introduced by this task.

### 2. Resolve live environment prerequisites

**Inputs required from the deployment/API owners**

- Absolute HTTPS API origin for the target environment.
- Exact API workspace slug for each BFF workspace. The current hosted pilot uses BFF workspace `pilot-workspace`; define the server-side mapping to the API workspace explicitly.
- API reachability decision: public HTTPS, or private connectivity details including VPC, routes, security groups, DNS, and TLS certificate requirements.
- Secret/key ownership and expiry/rotation contact.

**Work**

- Confirm the origin is canonical and reachable from the owning domain Lambdas without redirects to a different host.
- Create a distinct API `reader` key for the BFF and environment, with finite expiry (recommended 90–180 days, within the API maximum of 365 days).
- Store the full key as a raw Secrets Manager secret value, record only its ARN in deployment configuration, and confirm the embedded workspace matches the configured API workspace.
- Keep the hosted stack in mock mode until every prerequisite is available. Never put the raw key in shell history, SAM parameters, CloudFormation outputs, or source control.

**Acceptance:** A deployment configuration review shows origin, workspace mapping, and secret ARN only; the key is present only in Secrets Manager; Lambda can establish HTTPS to the API.

### 3. Finish Overview projection

**Work**

- Compare `OverviewOut` with every visible Overview UI field and the current BFF response type. (Implemented: aggregate counts, quantum status counts, algorithm rows, certificate expiry count/list, readiness.)
- Remaining: map scan timestamps only if the UI consumes them; keep UI-only/demo fields absent from live output.
- Preserve exact totals, nullability, units, and time-window semantics. Do not derive a total from a bounded list or query a duplicate summary endpoint without a visible unmapped consumer.
- Use the schema-shaped mock fixture first; compare with a redacted live response before treating fields as production-verified.

**Acceptance:** Every live Overview field displayed by the UI has an exact source property or documented transform. Unsupported fields remain explicitly unavailable or are removed from the live response according to the approved mapping; live errors never produce fixture success data.

### 4. Wire Discovery routes

Implement as small slices through `DiscoveryFunction`:

1. **Runs (implemented):** call `/runs`, request `limit + 1`, apply bounded offset, project to `{items, has_next}`, and preserve nullable `finished_at`.
2. **Code:** call `/observations?surface=Code`; map only declared observation fields. Do not infer provider, branch, file/line, or quantum status from free-form evidence.
3. **Network:** call `/endpoints`; use `/certificates` only for visible values not already present. Join strictly by certificate ID and leave unmatched fields unavailable.
4. **Cloud KMS:** call `/keys`; retain the distinction between key state, rotation status, and `quantum_status`.
5. **IAM and Infrastructure:** keep unavailable until the API owner provides a supported operation and field contract. Do not return empty live success responses.

**Acceptance:** Paging, IDs, field semantics, authorization, errors, and null/empty states match the UI mapping spec. No static fixture fallback is possible in live mode.

### 5. Wire Graph and Integrations

**Graph / `AnalysisFunction` (implemented)**

- Call `/graph` and project nodes/edges to the existing `{assets, algorithms, relationships, partial, demo}` contract.
- Preserve IDs and edge direction. Project only documented asset-to-algorithm `uses` relations; set partial from upstream truncation and do not imply completeness for truncated results.

**Integrations / `IntegrationsFunction` (implemented)**

- Call `/connectors` and `/sources`; project only fields needed by the current UI.
- Do not expose source config, credentials, or secret values. Do not label `enabled` as connection health or invent last-run/error state.

**Acceptance:** Each current visible row/card is sourced from a specific API field. Unsupported integration health, CRUD, graph filtering/impact, and other absent capabilities remain unavailable until separately specified.

### 6. Wire Inventory and Reports only where in scope

- Inspect actual UI consumers for `/api/assets/*`, `/api/reports/*`, and risk routes before adding upstream calls.
- Implement only the operations required by visible approved consumers; use authoritative API totals and IDs, enforce bounded pagination, and preserve the public BFF contract when semantics match.
- Do not infer that every API operation must be called because it exists in OpenAPI. Track unsupported or unused fields explicitly.

**Acceptance:** Each implemented route maps to one owning domain Lambda and one documented upstream operation; omitted operations have no current approved UI consumer or are explicitly blocked by missing API capabilities.

### 7. Extend deployment configuration and IAM by domain

- For Overview, Discovery, Analysis, and Integrations, inject non-secret API origin/workspace/secret reference values and grant only those functions access to the exact secret ARN. (Implemented in the SAM template.)
- Grant `secretsmanager:GetSecretValue` only on the exact secret ARNs needed by that Lambda. Do not grant the Auth Lambda or static frontend access to API keys.
- Keep mock/live selection explicit per domain or define a clear stack-wide mode that makes every unwired domain fail closed. Never label fixture output as live and never silently fall back from a live upstream failure.
- Add private VPC networking only if API reachability requires it; record egress/DNS/TLS and cost implications before enabling.
- Update deployment instructions and architecture diagram whenever the configured live domains or IAM access change.

**Acceptance:** SAM template validation and a policy review show least-privilege secret access, explicit mode selection, and fail-closed behavior for missing configuration.

### 8. Verify and deploy in stages

1. Run API contract tests after the API docs change.
2. Run BFF unit/contract tests for each projection and upstream failure case.
3. Run TypeScript checks and the Docker-free AWS build.
4. Verify in mock mode that existing Cognito login, logout, navigation, and fixture/demo labels still work.
5. In a non-production AWS stack, sign in with an allowlisted Cognito subject and call each live route. Confirm unauthenticated and denied-feature requests stop before upstream access; valid requests use the configured API workspace key.
6. Verify API `401`/`403`, timeout, malformed JSON/schema, oversize body, and network failure behavior; confirm logs and responses do not expose credentials or upstream bodies.
7. Compare each visible UI value against the redacted live response and mapping inventory. Confirm no live route falls back to fixtures.
8. Deploy production only after the non-production acceptance evidence is complete; document rollback to mock mode and the legacy Lambda route strategy.

**Acceptance:** API/BFF checks and build pass; deployed login-to-resource flow succeeds for the intended workspace; no unauthorized request reaches the upstream API; live values match the mapping inventory; rollback is documented and available.

## Verification record

- BFF suite: 76 tests passed, including the live read route registration, authorization, Discovery and Inventory projections, Risk factors, and CSV export.
- TypeScript: application and fixture BFF projects compiled successfully. The Next.js static export and type check completed during `npm run build:aws`.
- SAM: basic template validation passed. `sam validate --lint` reports W1030 on the exact secret ARN `Ref` because the parameter's default is blank; its allowed pattern requires a Secrets Manager ARN for live deployments. SAM packaging reached `NpmCI` but failed with npm's `Exit handler never called` error, so the complete AWS artifact is not verified.
- Local API: OpenAPI advertises `WorkspaceApiKey` on Overview. A direct authorized Overview request returned `200`. The updated BFF was exercised in-process against that API using the workspace reader key. The test session was injected for this probe.
- Hosted and browser acceptance: pending a reachable HTTPS environment, populated representative records, and a deployment smoke test.

## Blockers and external inputs

| Blocker | Needed from | Unblocks |
| --- | --- | --- |
| API HTTPS origin for AWS | API/deployment owner | Hosted live configuration and endpoint verification; the local development origin is known |
| API workspace slug and BFF-to-API workspace mapping | Tenant/API owner | Correct tenant routing and key validation |
| Manually created `reader` key and Secrets Manager ARN | API administrator/deployment owner | Live API authorization |
| API network reachability details | Infrastructure owner | Lambda-to-API connectivity |
| Redacted representative live responses | API owner | Final field/schema verification |
| Python environment with API development dependencies | API project maintainer/build environment | Execute API docs contract tests |

Code implementation can proceed using schema-shaped mocks while these deployment inputs are pending. Live deployment remains blocked until the origin, workspace/key, and network path are ready.

## Credential rotation

- Create a second key with a new name, update the Secrets Manager secret, wait at least five minutes for the current BFF key cache to expire, verify successful calls with the new key, then revoke the old key.
- The API's immediate rotate operation is not the no-outage path because it invalidates the previous secret immediately.
- On suspected exposure, revoke promptly, replace the secret, and verify recovery without logging the credential.

## Out of scope

- Automatic key provisioning/rotation and Cognito-subject to API-user linking.
- API capabilities without an approved contract, including IAM/Infrastructure data, connection health, and migration status.
- UI redesign or framework changes.
