# CipherCtrl frontend port · implementation brief for another LLM

Use this entire document as the task prompt. The source of truth for delivered behavior is the working CipherCtrl Angular app and its tests. The supplied prototype is the visual reference. Port the behavior to the target frontend framework using that project's routing, state, UI primitives and test stack. Preserve compatible target behavior. **Reuse the existing CipherCtrl BFF as-is.** The deliverable is the new frontend, its connection to the existing BFF, and verification evidence.

## Scope and assumptions

1. Users admitted to the Cognito pilot are read-only Analysts. Current usable data is synthetic and workspace-scoped. The Cognito pilot accepts an allowlist of subjects, resolves a mocked Analyst identity for each admitted subject, and stores sessions in DynamoDB. It supports seven delivered sections. The hosted AWS pilot artifacts exist; cloud rollout and verification are tracked separately.
2. Serve the frontend and BFF under one browser origin. The target dev server or existing reverse proxy must forward `/api/**` to the running BFF, preserving cookies, queries, redirects and the expected host. The current registered local origin is `http://localhost:4200`, with the BFF normally on loopback port 3000. Stop the Angular frontend before using that port for the replacement. A different host or port requires corresponding BFF/Cognito integration settings.
3. Keep authentication, token exchange, session storage, access checks, exports and business calculations in the existing BFF. The browser uses relative `/api/...` URLs and its same-origin cookie. The browser has no Cognito client secret, AWS credentials, access or refresh tokens, direct database access, or direct `/v1/*` calls. The BFF owns callback handling.
4. A section is available only when a permission is explicitly true and its feature flag is explicitly true. Missing values deny access. The frontend mirrors this policy for navigation and route handling. The BFF remains the enforcement point. Current fixture policy and fixtures do not establish live OPA decisions or API readiness.
5. Match the delivered UI and its states, including intentional gaps. Preserve known zero, empty collections and unavailable values as distinct. Never infer global counts or filter options from one page. Use server-driven pagination and cancel obsolete reads. Keep explicit demo indicators.
6. The existing BFF contracts and tests override assumptions in the migration brief if they differ. Check the source files and one redacted response before depending on optional fields. Record any mismatch as a question. Keep the existing OpenAPI and backend handoff as integration evidence.

## User stories and implementation tasks

| Port task | User story and required behavior | Source trace |
| --- | --- | --- |
| PORT-01 · App shell | As an Analyst I can navigate a responsive, consistent application. Recreate grouped sidebar, collapse/drawer, top bar, identity, sign-out, theme toggle, skip link, focus styling, and page headers. Use outline icons, compact inputs and buttons, responsive tables, status badges, empty/error/loading states and a consistent light/dark theme. Preserve the delivered navigation order. | CC-02, CC-07, CC-15A, UI-01–03, CC-29 |
| PORT-02 · Session and routing | I can sign in and return to an allowed requested route. Bootstrap session, permissions, then flags. Filter navigation and guard direct routes. When an established session receives a protected BFF `401` or its advertised expiry arrives, clear protected state, cancel reads and send me to sign-in with the eligible return path. A `403` leaves the session active. Logout clears local state and uses the existing CSRF contract and Cognito continuation. | CC-05–08, CC-15, AUTH-US01–04, AUTH-03.3–.4 |
| PORT-03 · CryptoBOM list | I can search by supported term, filter, page, reload and share my view. Keep URL query state, default page size 10, Apply/Clear and offset reset. Use Type, State and Application dropdowns with the returned options where available. Add Quantum only when supported by the BFF preview. Show Asset/ID, Type, Application, State, Algorithm, Quantum, Source, Environment, Last seen and Risk in the delivered layout, with blank cells for unmapped values. Keep the full UUID available when the display is shortened. | CC-09 onward, CC-15B, UI-06, TP-04 BOM-01–03 |
| PORT-04 · CryptoBOM tabs and detail | I can browse All assets, Applications, Algorithms, Keys, Certificates, Libraries, Protocols, Endpoints, Third-Party, Unmapped and Asset History. Use `type=ALGO` for Algorithms and supported type filters for Keys, Certificates, Libraries and Endpoints. Applications, Protocols, Third-Party, Unmapped and Asset History are empty views in the current delivery. Use the existing column layouts. Clicking a row opens the routed right-side asset sheet, full width on mobile. Preserve filters behind it. Close, Escape and browser Back return focus. Deep link/reload opens the sheet. Render authorized metadata, algorithm uses, links and findings. | CC-15C, UI-07, TP-04 BOM-03 |
| PORT-05 · Overview | I can read the five KPI cards and four breakdown widgets independently. Include PQC Readiness, Cryptographic assets, Quantum-vulnerable, HNDL-exposed assets, and Certs expiring in 90 days. Include inventory by quantum status, findings by severity, Algorithms in use as horizontal bars, and Expiring certificates as UTC calendar days left. Support today, expired and unknown. Use accessible visible labels and numeric chart values. Link the entire authorized KPI card surface, with full-card keyboard focus. Readiness and HNDL link to Reports. Assets links to CryptoBOM. Quantum links to CryptoBOM, prefiltered only if supported. Certificates links to the certificate view. Eligible certificate rows link to asset details. | CC-16–17, UI-04–05, TP-04 OVR-01–04 and full-card follow-up |
| PORT-06 · Discovery Center | I land on Overview, with Connected sources cards for Code, Network, IAM, Cloud & KMS, Infrastructure and PKI. They are UI-only; show connection status unavailable. The first five link to their existing asset tabs. PKI is informational. Surface tabs show correlated assets using the prototype's column structure, with confirmed fields filled and unmapped cells blank. Scan History displays newest-first executions, status badges, UTC timestamps and authorized counters. Preserve old paging links when routing to Scan History. | CC-18–19, UI-08, TP-04 DSC-01–03 and connector-card follow-up |
| PORT-07 · Crypto Graph | I can inspect asset-to-algorithm edges. Use two node groups with distinct colors and a text legend, highlight selected connections, and synchronize with the accessible relationship list. Clear returns focus to the selected node. Represent demo, partial, empty and unavailable states. The BFF bounds fixture graph size. | CC-22, CC-28, UI-09, TP-04 GRF-01 |
| PORT-08 · Risk Prioritization | I can compare **individual asset** scores and select an asset to read its reported factors. Use the advertised direction and scale, sort unknown scores last, preserve zero, and stack the detail panel on narrow screens. Overview finding counts are a different measure. | CC-23, UI-10 |
| PORT-09 · Reports | I can download the existing authorized CycloneDX JSON and Certificate Expiry & Algorithm CSV. Show two distinct cards and accessible download names. Use the BFF bytes, approved MIME and filename, and show loading/success/error without creating a client-side export substitute. | CC-20–21, UI-11 |
| PORT-10 · Integrations | I can view connector cards grouped by surface and a configured source table showing source name, connector, enabled/disabled state and last run. Use an uncategorized fallback and safe empty state. Use only the returned redacted projection. | CC-24, UI-12 |
| PORT-11 · Verify the port | I can operate the app on desktop and mobile, in either theme and by keyboard. Verify each slice separately before moving on, then run the complete target regression suite. Capture screenshots and record unsupported data and open integration dependencies. | CC-27–29, UX-06, TP-04 |

## Browser routes and BFF integration

| Browser route | BFF endpoint and shape |
| --- | --- |
| `/login` | Top-level navigation to `GET /api/auth/start?returnTo=<encoded internal route>`. Cognito callback is `GET /api/auth/callback` handled by the BFF. |
| Authenticated shell | `GET /api/session` → `{subjectID,workspaceId,role,displayName,expiresAt,csrfToken}`. `GET /api/navigation/access` and `GET /api/config/features` → boolean maps keyed by `nav.*`. `POST /api/auth/logout` with `X-CSRF-Token`. Fixture success is 204; Cognito pilot can return `{continueTo:"/api/auth/signed-out"}`. Only honor that exact continuation and navigate at the browser level. |
| `/`, `/overview` | `GET /api/overview`. Use `crypto_assets,findings_by_severity` and optional fixture fields `pqc_readiness_score,quantum_vulnerable_assets,certificates_expiring_within_90_days,hndl_exposed_assets,hndl_expiry_window_days,inventory_by_quantum_status,algorithms_in_use,expiring_certificates,quantum_filter_available,demo`. |
| `/discovery`, `/discovery/overview` | Overview is UI-only. Plain `/discovery` opens Overview. A legacy `/discovery` URL carrying `limit` or `offset` opens Scan History and preserves both. |
| `/discovery/scans` | `GET /api/discovery/runs?limit=&offset=` → `{items,has_next}`. |
| `/discovery/{tab}` | `GET /api/discovery/{tab}?limit=&offset=` → `{total,items,demo?}`. Tabs are `code,network,iam,cloud-kms,infrastructure`. |
| `/cryptobom` | `GET /api/assets` with `q,type,state,application,limit,offset`; optional fixture-only `quantum`. Response `{total,items,demo?,filterOptions?}`. The frontend-only `view` query selects placeholder tabs and is never sent to the BFF. |
| `/cryptobom/:assetId` | `GET /api/assets/{assetId}` → metadata, `algorithms[]`, `links[]`, `findings[]`. Preserve list query on routing. |
| `/graph` | `GET /api/graph` → `{assets,algorithms,relationships,partial,demo}`. |
| `/risk` | `GET /api/risk` → `{items,scale,demo}`. Items include `id,name,score,factors`; scale includes `min,max,higherIsRiskier`. |
| `/reports` | `GET /api/reports/cbom` → `application/json`, filename `cipherctrl-cbom.json`. `GET /api/reports/certificates` → `text/csv`, filename `cipherctrl-certificate-expiry-algorithm.csv`. |
| `/integrations` | `GET /api/integrations/sources` → `{connectors,sources,demo}`. |

Use section keys `nav.overview`, `nav.discovery`, `nav.cryptobom`, `nav.graph`, `nav.reports`, `nav.risk`, and `nav.integrations`. The home route selects the first available delivered section. If none are available, show the signed-in shell with **No features available**. Missing sessions go to sign-in. Protect all deep links and preserve login return paths. Keep unknown routes on an unavailable page.

## Work already delivered outside the target frontend

- Workspace setup, build and lint checks, Fastify runtime and error envelope, API contract tests, synthetic fixtures, feature configuration, navigation policy, inventory/report projections and local test harness are existing capabilities to reuse. Fixture records were expanded across all sections and downloads.
- Cognito managed login, browser-bound authorization transaction, PKCE, token verification and nonce validation, one-workspace admission, DynamoDB session expiry and revocation, and Cognito logout are BFF work. Current session defaults are 15 minutes idle, 60 minutes absolute and a cap at token expiry, with reauthentication. The local sign-in round trip was user-verified.
- SAM templates, Lambda adapter, CloudFront/S3 hosted test package and deployment notes already exist. Rebuild or upload the new frontend artifact to the existing test flow when authorized. Hosted end-to-end verification depends on AWS deployment status.
- Live backend activation, external OPA integration, provider OAuth and ITSM/CI/CD actions, source mutations, widget authoring/persistence, extra Discovery counters, and other undelivered navigation sections remain outside this port. Leave contract-dependent inventory cells and tabs blank where the current BFF cannot supply them. CC-25 and CC-26 are blocked backend work. CC-30's Nx advisory investigation is specific to the source toolchain.

### Source task index

| Source tasks | Implemented change or recorded status |
| --- | --- |
| CC-01–04 | CC-01 workspace/tooling, CC-02 Angular boot shell, CC-03 Fastify/Lambda runtime and safe error envelope, CC-04 baseline OpenAPI fixture validation. |
| CC-05–08 | CC-05 fixture login/session/logout, CC-06 policy and fixture isolation, CC-07 feature/permission endpoints and child flag rules, CC-08 frontend sign-in and guarded navigation. |
| CC-09–12 | CC-09 protected asset list, CC-10 protected detail, CC-11 frontend search/filters/paging, CC-12 routed detail and return focus. |
| CC-13–14 | CC-13 workflow and browser regression, CC-14 local review and slice-exit evidence with outstanding release gates. |
| CC-15, CC-15A–C | Shared navigation, reference theme and shell, inventory toolbar/table redesign, routed asset sheet. |
| CC-16–19 | CC-16 Overview projection/fixtures, CC-17 Overview widgets, CC-18 Scan History, CC-19 Discovery asset tabs. |
| CC-20–24 | CC-20 CycloneDX download, CC-21 certificate CSV, CC-22 Crypto Graph, CC-23 asset Risk, CC-24 read-only Integrations. |
| CC-25–27 | CC-25 source writes and CC-26 provider workflows blocked and verified unavailable. CC-27 cross-section regression and release evidence. |
| CC-28–30 | CC-28 drawn Crypto Graph, CC-29 local accessibility/responsive verification and graph contrast fix, CC-30 Nx investigation with remediation deferred to a stable release. |
| UI-01–12 | Typography, icons/shell, shared controls, KPI cards, chart colors, inventory list, asset sheet, Discovery badges/tabs, Graph selection, Risk details, report cards and connector grouping. UI-13–18 track pending contracts or scope. |
| TP-04 and follow-ups | Overview links, horizontal bars and days remaining, Discovery default Overview/scan routing and correlated asset columns, CryptoBOM dropdowns/additional tabs and quantum preview, graph colors, full-card click targets, six Discovery connector cards. |
| AUTH-01–05 | AUTH-01 identity/session decisions and backend handoff, AUTH-02 Cognito transaction/callback and mocked identity, AUTH-03 DynamoDB adapter/session lifecycle and UI recovery/logout, AUTH-04 local pilot evidence, AUTH-05 activation still gated. |
| Pilot operations | Expanded test data, multi-section Cognito fixture startup, DynamoDB SAM stack, hosted Angular/Lambda package with deployment guide and secret reference validation, and cross-team architecture and API mapping documents. |

## Implementation order and acceptance evidence

1. Inspect the target project and the reference Angular app. Produce a route/component map and identify existing reusable components. Read the BFF response types and tests for the routes above. Capture visual anchors for Overview, Discovery Overview, CryptoBOM list/sheet and Graph in light/dark and narrow/wide layouts.
2. Wire the same-origin proxy, authentication and shell first. Verify successful login, denied routes, disabled feature flags, sign-out, credential redaction, and expired or server-rejected sessions. Include an already-signed-in reload case.
3. Port CryptoBOM list/detail as the first protected vertical slice. Verify filters, paging and URL restore, direct sheet link, Escape and focus return, no data flash on expiry, and typed API request/response behavior.
4. Port Overview, Discovery, Graph, Risk, Reports and Integrations with existing adapters. Verify every delivered route with the fixture BFF, both downloads, card links, Graph selection, read-only access, and loading/error/empty states.
5. Run lint, type checking, production frontend build, component tests and browser regressions. Include desktop and mobile in both themes, keyboard and focus checks, route reloads and at least one permission/flag denial. Document screenshots, commands, pass/fail results and any live verification that remains pending.

## Source references to provide with this prompt

- [Angular app source](../apps/cipherctrl-ui/src/app) · [Browser regression](../e2e/cryptobom.test.mjs)
- [BFF source](../apps/bff/src) · [Fixture runtime](../apps/bff/fixture) · [Local startup](../README.md)
- [Original implementation plan](../tasks/plan.md) · [Remaining sections plan and reports](../tasks/remaining-sections-plan.md) · [TP-03 follow-ups](../tasks/local-follow-up-plan.md)
- [Visual audit](ui-parity-audit.md) · [UI-01–12 implementation](../tasks/ui-parity-implementation-report.md) · [TP-04 observations](../tasks/ui-observations-plan.md)
- [Login backlog](../tasks/live-login-session-backlog.md) · [Hosted pilot guide](hosted-pilot-deployment.md) · [Backend contract handoff](api-review/backend-meeting-handoff.md)
