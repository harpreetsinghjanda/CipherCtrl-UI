# Overview, Discovery Center, Crypto Graph and Integrations: where each widget, tab and column gets its data

> **Port note (2026-11-29):** Sections 1–7 document the original tenant UI and its `/v1/workspaces/...` API. They are retained as a source reference. The current Next.js port uses the separate `/api/*` contracts documented in section 8; do not treat the legacy endpoints or fields below as current routes.

Scope: the tenant UI pages `app/page.tsx` (Overview), `components/discovery/*` (Discovery Center and its tabs), `components/graph/crypto-graph.tsx` (Crypto Graph) and `app/integrations/page.tsx` with `components/integrations/source-dialog.tsx` (Integrations). The CryptoBOM page has its own file, [cryptobom-data-map.md](cryptobom-data-map.md). Written from the code on 2026-11-28; I did not run the pages. If this file and the code disagree, the code and the captured API fixtures (`ui/platform-tenant-ui/tests/fixtures`) are right.

Follow [the UI/BFF/API verification plan](../tasks/plan-ui-bff-api-data-mapping.md) before carrying these source-UI endpoint names or field mappings into the current app's BFF contract.

## 1. How the data gets to these pages

Nothing here calls the API from the page itself, except the writes listed in section 6. After sign-in `lib/live.tsx` (`fetchAll`) loads everything in one parallel round trip, `lib/adapt.ts` converts it, and the pages read in-memory lists. All paths below are `GET /v1/workspaces/{workspace}/...` (the client adds the workspace); ids are readable references (`AST-`, `RUN-`, `SRC-`, `COR-`, `APP-`, `HOST-`).

| Loaded as | Endpoint | Rows asked for | Used by |
| --- | --- | --- | --- |
| `loaded.overview` | `/reports/overview` | one document | Overview |
| `SUMMARY` | `/risk/summary` | one document | Overview |
| `APP_RISKS` | `/risk/applications` + `/applications` | 200 | Overview |
| `RISK_BY_RESOURCE` | `/risk/assets` | 200 | Overview (top-risk assets) |
| `TRENDS` | `/history/readiness` | all points | Overview charts |
| `ASSETS` | `/observations` (500) + `/assets` (200) | | Overview, Discovery, Graph focus |
| `CODE_FINDINGS` | `/observations` filtered to `surface = Code` | (same 500) | Discovery > Code |
| `NETWORK_FINDINGS` | `/endpoints` (+ `/certificates` for the key) | 200 | Discovery > Network |
| `CLOUD_FINDINGS` | `/keys` | 200 | Discovery > Cloud & KMS |
| `IAM_FINDINGS`, `INFRA_FINDINGS` | none | | Discovery > IAM, Infrastructure (always empty) |
| `scans` | `/runs` | 100 | Overview, Discovery > Scan history |
| `sources` | `/sources` | all | Integrations, Discovery cards, scan dialog |
| `connectorTypes` | `/connectors` | all | Integrations add dialog |
| `connectors` | `/sources` + `/connectors` + `/reports/coverage` | | Discovery KPIs and overview cards |
| `correlations` | `/correlations` | 200 | Discovery > Correlation review |
| `GRAPH_NODES`, `GRAPH_EDGES` | `/graph` | server default 200 nodes | Crypto Graph |

Every list is capped at the page size shown; the pages show what was loaded, not the API's `total`.

---

## 2. Overview (`/`)

### 2.1 The eight KPI cards

| Card | Value comes from | Hint comes from | Notes |
| --- | --- | --- | --- |
| PQC readiness score | `/risk/summary` `pqc_readiness_score` | `/reports/overview` `history_started_on` | shows "-" when null |
| Cryptographic assets | `/reports/overview` `crypto_assets` | `observations`, `crypto_assets` | the hint reads "N algorithm uses on M resources", but `crypto_assets` counts distinct crypto assets (algorithm, key size, role), not resources; the resource count is `overview.resources`, which the UI does not read |
| Quantum-vulnerable | `/risk/summary` `quantum_vulnerable_assets` | percentage of `assessed_assets + not_assessed_assets` | links to CryptoBOM filtered to vulnerable |
| Critical applications | `/risk/summary` `critical_applications` over `applications` | | "scored 80+" |
| HNDL-exposed assets | `/risk/summary` `hndl_exposed_assets` | | |
| Certs expiring in 90d | `/reports/overview` `expiring_certificates` **length** | | **the API list is capped at five**, so this never exceeds 5. The true count is `certificates_expiring_within_90_days`, which the UI does not read |
| Unmapped assets | `/reports/overview` `orphans` | | assets with no application and no link |
| Open remediation | `/findings` (500 loaded) not in resolved, accepted risk or false positive | resolved count from the same list | not `overview.open_findings`; capped at 500 findings |

### 2.2 Charts and lists

| Widget | Endpoint | Fields | Notes |
| --- | --- | --- | --- |
| Inventory by quantum status (area chart) | `/history/readiness` | `points[].date`, `quantum_vulnerable`, `quantum_safe` | x label is the date without its year; needs two nightly snapshots, otherwise a message |
| PQC readiness trend | `/history/readiness` | `points[].readiness` | null counts as 0 |
| Risk distribution (bars) | `/risk/summary` | `assets_by_severity` | bar width = count over `assessed_assets + not_assessed_assets`, so unassessed assets dilute it; title says "N resources" |
| Highest-risk applications (first 6) | `/risk/applications` | `risk_score`, `vulnerable_assets`, `hndl`, `readiness`; name and business unit from `/applications` | the "x/y vulnerable" denominator is the count of loaded observations of that application, not the API's `assessed_assets` |
| Algorithms in use | `/reports/overview` | `algorithms_in_use[].name`, `assets`, `quantum_status` | top ten; red bar when quantum status is vulnerable or weak |
| Top-risk assets (5) | `/risk/assets` + `/observations` | score and severity from `/risk/assets`; name from the observation's `resource`, algorithm from the observation's `name` | one row per resource; the algorithm shown is the first loaded observation's, not `top_use` |
| Expiring certificates (5) | `/reports/overview` | `expiring_certificates[].name`, `key_algorithm`, `application`, `days_left` | critical badge at 30 days or fewer |
| Migration programme | none | | the list comes from a session-only store in the browser (no server storage exists yet) |
| Recent discovery activity (4) | `/runs` | `surface` (to the source label), `status`, `scope`, `resources_succeeded` ("findings"), `started_at` | only runs with role discovery |
| Context sources | `/reports/overview` | `context_sources[].name`, `connector`, `status`, `applications`, `servers`, `last_sync` | status `connected`, `never_run`, `partial`, anything else shown as Failed |

Not used from `/reports/overview`: `surfaces[]`, `gaps[]`, `findings_by_severity`, `findings_unassigned`, `findings_accepted_risk`, `last_scan_at`, `crypto_assets_new_7d`, `assets_by_risk`, `inventory_by_quantum_status`.

The header buttons do not call the API: "Ask" opens the assistant (a fixed-rule lookup over the loaded data, no model), "Executive report" and "Run discovery" are links.

---

## 3. Discovery Center (`/discovery`)

### 3.1 KPI cards above the tabs

| Card | Source | Notes |
| --- | --- | --- |
| Connected sources `x/y` | `/sources` (`last_run.status`) | a source with no run counts as not connected; failed = Error; queued, running, processing = Syncing; completed **and partial** = Connected. The hint "Across 7 connector categories" is fixed text |
| Running scans | `/runs` `status` | any status other than completed, partial or failed; the hint lists run ids |
| Raw findings (30d) | length of the Code, Network, IAM, Cloud and Infrastructure lists | **not** thirty days and not raw findings: it is the number of loaded code observations plus endpoints plus keys (IAM and Infrastructure are always 0); the hint says "correlated into N CryptoBOM assets" using the observation count |
| Awaiting correlation review | `/correlations` `status = needs_review` (counted in the browser over the 200 loaded) | the API's `counts.needs_review` would be exact and is unused |

### 3.2 Tab: Overview (six source cards)

The cards are fixed (Code, Network, IAM, Cloud, Infrastructure, PKI). Each is filled in the browser:

| Card field | Source | Problem |
| --- | --- | --- |
| Findings | length of that source's list (above); PKI = count of observations whose surface maps to PKI | IAM and Infrastructure always 0 |
| Assets | count of loaded observations with that source label (from `/observations` `surface`) | counts observations, not resources |
| Vulnerable | observations whose `name` is vulnerable or weak in the **static algorithm catalogue** in `lib/algorithms.ts` | not the API's quantum status |
| "N connectors - last sync" | `/sources` through `toConnector` | the card matches connectors by category names (`Code repositories`, `Network discovery`, `IAM platforms`, `Cloud platforms`, `KMS and HSM`, `PKI and certificate management`, `k8s`), but the category the adapter produces is the connector's surface (`Code`, `Network traffic`, `Cloud`, `Filesystems`), so nothing matches: every card reads "0 connectors", no last sync, and "Healthy" |
| Healthy / N error | same match | so never shows an error |
| "View findings" / "Scan now" | none (navigates, opens the scan dialog) | |

The real per-surface numbers exist: `/reports/overview` `surfaces[]` (`status`, `sources`, `resources`, `observations`, `last_scan`) and `/reports/coverage`, neither used here.

### 3.3 Tab: Code

Rows: observations whose `surface = Code` (`/observations`).

| Column | Response field | Notes |
| --- | --- | --- |
| Repository | `resource` | |
| (small line) | fixed `GitHub` and `default` | provider and branch are hard-coded; the API gives neither |
| Location | `evidence.examples[0].file`, `.line`, else `location` split at `:` | |
| API | `method` | |
| Algorithm | `name` | |
| Language | extension of the file | derived |
| Application | `/assets` `application` of the resource | |
| Quantum | static catalogue by algorithm name | not the API |
| Conf. | `confidence` | High 90, Medium 70, Low 40, else 60 |

Row click opens the CryptoBOM detail sheet (the id is the observation id, which the sheet looks up, so it works). Not available: library (always blank), branch, provider.

### 3.4 Tab: Network

Rows: `/endpoints` `items[]`.

| Column | Response field | Notes |
| --- | --- | --- |
| Endpoint | `host`, `port` | |
| (small line) | `ip_address` ("not recorded" when empty), `environment` | environment mapped to Production, Staging, Development, DR, Unknown |
| Protocol | `tls_version` | red for TLS 1.0/1.1/SSL, green for 1.3 |
| Cipher suite | `cipher_suite` | |
| Key exchange | `key_exchange` | the quantum badge beneath it uses the static catalogue on that string |
| Signature | `signature_algorithm`, else the certificate's | |
| Cert key | `/certificates` `public_key_algorithm`, `public_key_size`, looked up by the endpoint's `certificate_id` | |
| Application | `application` | |

Fields returned and unused: `key_exchange_group`, `certificate_name`, `certificate_key`, `not_after`, `internet_facing`, `quantum_status`, `risk_score`, `hndl`, `owner`, `last_seen`.

Row click goes to `/cryptobom?asset=<endpoint id>`, an `AST-` resource id, but the CryptoBOM sheet looks assets up by **observation** id (`OB-`), so it most likely opens nothing (not run).

### 3.5 Tab: IAM and Tab: Infrastructure

No data source exists: `IAM_FINDINGS` and `INFRA_FINDINGS` are never filled, so both tabs are always empty. The column definitions (integration, protocol, signing, federation, token lifetime; host, library, support, protocols, runtime evidence) have no API behind them. There is no IAM connector, and the ServiceNow servers go to `itsm_hosts`, not to this list.

### 3.6 Tab: Cloud & KMS

Rows: `/keys` `items[]` (every key, key pairs included).

| Column | Response field | Notes |
| --- | --- | --- |
| Resource | `name` | |
| (small line) | fixed `AWS`, `origin`, `region` | provider is hard-coded |
| Key spec | `key_spec`, else `algorithm-key_size` | |
| Rotation | `key_state` | **mislabelled**: it shows the key state (enabled, disabled), not rotation; the API has no rotation field |
| HSM | `origin` contains "hsm" | |
| Application | `application` | |
| Quantum | static catalogue by the key spec string | specs such as `RSA_2048` are not in the catalogue, so most show "review" |

Row click has the same `AST-` id problem as the Network tab.

### 3.7 Tab: Scan history

Rows: `/runs` `[]` (100 newest).

| Column | Response field | Notes |
| --- | --- | --- |
| Scan | `id` (`RUN-…`) | |
| Connector (name) | `source_id` looked up in `/sources` `name` | falls back to the id |
| (small line) | `surface` (to Code, Network, Cloud, PKI, IAM, Infrastructure), or "Context sync" for role context | |
| Scope | `scope` | |
| Started | `started_at` | |
| Duration | `duration_seconds` | `3m 04s` form |
| Status | `status` (completed, partial, failed, otherwise Running); running shows `progress.percent` | error text from `error` |
| Findings | `resources_succeeded`; for a context run `context_items` ("6 applications, 7 servers") | |
| New | `assets_created` (a dash for a context run) | |
| Actions: Retry | `POST /sources/{source id}/run` | only for failed or partial runs |

Unused from the response: `trigger`, `finished_at`, `record_count`, `quarantined_count`, `assets_updated`, `resources_attempted`, `resources_failed`, `error_count`, `complete`, `method`. The run detail endpoint (`/runs/{id}`, with the rejected records) is not used.

### 3.8 Tab: Correlation review

Rows: `/correlations` `items[]`; the status filter defaults to "Needs review".

| Element | Response field | Notes |
| --- | --- | --- |
| List title, confidence | `title`, `confidence` | |
| Status badge | `status` | needs_review, auto_matched, confirmed, rejected |
| "N match", "N records", "N conflict" | `match_type`, `records.length`, `conflicts.length` | |
| Detail: id | `id` | |
| Proposed application | `application` | name → id → name |
| Source records | `records[].source`, `label`, `asset_id` | source label is mapped from the connector type (tls to Network, github to Code, kms to Cloud, certs to PKI, others to ITSM) |
| Match evidence | `evidence[].type`, `value`, `matched`, `detail` | |
| Conflicts, Possible duplicates | `conflicts`, `duplicates` | |
| Confirm and merge | `POST /correlations/{id}/confirm` | then the lists reload |
| Reject | `POST /correlations/{id}/reject` | shown for every group; the API refuses it for the two kinds it reported itself (`can_reject = false`), and the UI does not read `can_reject` |

Not shown: `kind`, `ref`, `decided_by`, `decided_at`, `note`, `last_seen`. "Reopen" (`POST /correlations/{id}/reopen`) has no button. The text "records merged into one CryptoBOM asset" is the page's wording; the API records a decision, it does not merge assets.

### 3.9 "New scan" dialog

| Element | Source |
| --- | --- |
| Source list (grouped Discovery and Context) | `/sources` `name`, `connector_name`, `role` |
| Scope, Schedule | `/sources` `scope`, `cron`, `enabled` |
| Run now | `POST /sources/{id}/run` (admin only) |
| Progress, records handled, new assets | `/runs` for the returned run id: `progress.percent`, `resources_succeeded`, `assets_created`, `error` (for a context source the labels read items) |

---

## 4. Crypto Graph (`/graph`)

One call, `GET /graph`, with no parameters, so the API returns its default of 200 nodes; the response's `truncated`, `total_nodes` and `total_edges` are ignored, so a larger workspace is silently cut off (riskiest applications are kept first).

| Element | Response field | Notes |
| --- | --- | --- |
| Column placement | `nodes[].kind` | the UI maps kind to a column itself (`NODE_LAYER`); the API's `layer` is ignored; a kind the UI does not know is drawn as "Server / Container" |
| Node label | `label` (cut at 26 characters) | |
| Node colour | `vulnerable`, `severity` | red when vulnerable or critical/high, amber for medium, green otherwise; applications are red only when `vulnerable` |
| Edge | `from`, `to` | |
| Side panel: kind, label | `kind`, `label` | |
| "Quantum-vulnerable", severity badge | `vulnerable`, `severity` | |
| "Nothing links to it" | `orphan` | |
| Detail text | `detail` | |
| "N connected nodes highlighted" | computed in the browser by walking `edges` up and down | the API's `GET /graph/impact` does the same over the whole graph and is not used |
| Links for the selected node | `edges[].relation`, `evidence` | direction wording ("is X by") is the UI's |
| Application filter options | nodes with kind Application (`label`, `application_id`) | filtering is done in the browser over the 200 loaded nodes; the API filters (`application_id`, `kind`, `quantum_status`, `severity`, `algorithm`, `q`, `orphans`) are not used |
| "View risk" | `application_id` | opens `/risk?app=…` |
| "Find in the CryptoBOM" | `label` | opens `/cryptobom?q=<label>` |
| Opened from the CryptoBOM sheet | `asset_id` | `?focus=<observation id>` is turned into the resource and selects node `asset:<resource id>` |

Returned and not used: `quantum_status`, `risk_score`, `application`, `asset_type`, `layer`, and on edges `sources` (mapped to a source label but never shown) and `basis` (how the link was established: fingerprint_match, string_reference, arn_reference, manual, rotation, observed). The legend colours are fixed text.

---

## 5. Integrations (`/integrations`)

### 5.1 Source cards (Discovery sources, Context sources)

| Element | Endpoint | Field | Notes |
| --- | --- | --- | --- |
| Section split | `/sources` | `role` | discovery or context |
| Initials tile | `/sources` | `connector_name` | first two letters |
| Title | `/sources` | `name` | |
| "Context" badge | `/sources` | `role` | |
| Status badge | `/sources` | `last_run.status` | none = Never run; failed = Last run failed; partial = Last run had problems; queued, running, processing = Running; otherwise Connected |
| Description line | `/sources` | `connector_name`, `scope` | |
| Schedule | `/sources` | `cron`, `enabled` | preset names for the five known expressions, else `Cron <expression>` |
| "last run / last sync" | `/sources` | `last_run_at` | relative time |
| Error text | `/runs` | latest run with an `error` for that source | shown only when the last run failed |
| "Brought in …" (context) | `/runs` | `context_items` of the newest finished run | |
| Run now, Sync now | `POST /sources/{id}/run` | | admin only |
| Test connection | `POST /sources/{id}/test`, then polls `GET /jobs/{job_id}` once a second for 30 seconds | `status`, `result.ok`, `result.message` | |
| Edit | `PATCH /sources/{id}` | | |
| Delete | `DELETE /sources/{id}` | | confirms first; assets it found are kept |

Unused from `/sources`: `credential_kind`, `has_credentials`, `next_run_at`, `created_at`, `connector_type` (used only to choose a form).

### 5.2 Add and edit dialog

| Element | Endpoint | Field |
| --- | --- | --- |
| Connector choices (grouped by role) | `/connectors` | `type`, `display_name`, `role` |
| Description under the title, "what it collects" | `/connectors` | `description`, `collects` |
| Configuration form (fields, defaults, required, ranges) | `/connectors` | `config_schema` (JSON Schema, drawn by `SchemaForm`) |
| Credential form (secrets are write-only and never shown again) | `/connectors` | `credential_schema` |
| Default schedule | `/connectors` | `default_schedule` |
| Save (add) | `POST /sources` with `name`, `connector_type`, `config`, `cron`, `enabled`, `credentials` | the server validates again and its message is shown |
| Save (edit) | `PATCH /sources/{id}` | credentials are sent only when filled in |

Unused from `/connectors`: `version`, `capabilities`, `surface` (used elsewhere), `method`, `use_state`, `type_meta`, `credential_kind`.

### 5.3 "Not built yet" cards

These are not from the API. They are a fixed list, `MARKETPLACE` in `lib/ops.ts` (name, category, description, initials), shown for every entry whose name does not match a registered connector's `display_name`. A connector that is built but has a different display name from the list's entry shows both.

---

## 6. Writes these pages make

| Action | Endpoint |
| --- | --- |
| Run or retry a scan, sync now | `POST /sources/{id}/run` |
| Test a connection | `POST /sources/{id}/test`, `GET /jobs/{job_id}` |
| Add, change, delete a source | `POST /sources`, `PATCH /sources/{id}`, `DELETE /sources/{id}` |
| Confirm, reject a correlation | `POST /correlations/{id}/confirm`, `.../reject` |

After each, the page reloads everything (`reload()`).

---

## 8. Current Next.js port: UI → BFF → available data

Checked against the current UI/BFF code and the supplied CipherCtrl-Plane OpenAPI 3.1.0 schema on 2026-11-29. The AWS pilot currently returns synthetic fixture data and does not call the upstream `/v1/workspaces/...` API. Contract-shaped mock response bodies are in [upstream-api-mock-responses.json](../apps/bff/test/fixtures/upstream-api-mock-responses.json); they demonstrate schema shape, not captured live data or a wired adapter.

| UI area and visible data | UI request | Lambda / BFF projection | Available field and UI transform | Provenance / disposition |
| --- | --- | --- | --- | --- |
| Overview: PQC readiness, crypto assets, vulnerable assets, HNDL assets, certificates expiring in 90 days | `GET /api/overview` | `OverviewFunction` → `registerOverview` | Live projection maps supported fields from `/reports/overview`; missing API values remain absent and render “Unavailable”. HNDL window is UI-only because the API does not provide it. | API provides readiness, asset counts, HNDL count, and exact 90-day certificate count. No `/risk/summary` call is needed for these values. |
| Overview: inventory by quantum status, findings by severity, algorithms in use, expiring certificate rows | `GET /api/overview` | `OverviewFunction` → `registerOverview` | Live projection converts status count object to rows, API algorithm `name/assets/quantum_status` to UI algorithm fields, and certificate `not_after` to `expires_at`. Expiry KPI uses the exact API count, not list length. | Explicit BFF projection is implemented; schema-shaped unit case covers transforms. |
| Discovery surface tables: Code, Network, IAM, Cloud & KMS, Infrastructure | `GET /api/discovery/{code,network,iam,cloud-kms,infrastructure}?limit=&offset=` | `DiscoveryFunction` → scoped `registerAssetList`; page size defaults to 50 and is capped at 100 | Fixture mode returns `{total,items,demo}`. In API live mode these tabs return unavailable until IDs and field semantics are aligned with the UI asset contract. | API has observations, endpoints, certificates, and keys, but its `AST-*` IDs do not satisfy the existing UUID asset-detail route; IAM/Infrastructure also lack a confirmed contract. |
| Discovery scan history: source, surface, status, trigger, started, finished, records, quarantined, errors | `GET /api/discovery/runs?limit=&offset=` | `DiscoveryFunction` → `registerDiscoveryRuns`; page size defaults to 50 and is capped at 50; one extra row determines `has_next` | Live projection keeps current BFF row fields, requests bounded upstream pagination, and preserves nullable `finished_at`. | Implemented using API `/runs`; it does not expose upstream diagnostics or source IDs. |
| Crypto Graph: asset and algorithm nodes, use relationships, partial notice | `GET /api/graph` | `AnalysisFunction` → `registerCryptoGraph`; query parameters are rejected | Live projection keeps directed asset-to-algorithm edges regardless of the role-specific relation label and marks `partial` from API `truncated`. | Project only documented node references and asset-to-algorithm edges. |
| Integrations: connector catalogue grouped by surface; configured sources | `GET /api/integrations/sources` | `IntegrationsFunction` → `registerIntegrations`; unsupported query parameters are rejected | Live response includes safe connector catalogue fields and source `id/name/connector_name/enabled/last_run_at`. | Implemented using `/connectors` and `/sources`. Source `config` and credential metadata are excluded; `enabled` is not connection health. |
| Shared session and access gating used by these pages | `GET /api/session`, `/api/navigation/access`, `/api/config/features`; operational health `GET /api/healthz` | `AuthFunction` | Session identity and section/feature access decide which pages and links are available; health returns `{status:"ok"}` | Session endpoints use the DynamoDB-backed hosted pilot session and Cognito subject allowlist. Health is operational only, not page data. |

### Current port reconciliation

- The source map's `/reports/overview`, `/risk/*`, `/observations`, `/endpoints`, `/keys`, `/graph`, `/sources`, and `/connectors` endpoints are **not** current calls from these ported pages. The current implementation has no live upstream adapter for these page contracts.
- The old source-map findings about overview denominators, trends, applications, risk assets, certificate details, and migration planning do not apply as direct field mappings in this port: the current `/api/overview` contract contains a smaller fixture-backed summary. Do not silently bring over the old fields or claim equivalent production semantics.
- The old detailed Discovery rows (provider, branch, location, TLS fields, key rotation, quantum status, IAM/infrastructure attributes, correlation review, and source health/operations) are unsupported by the current BFF projection. The port now says “Unavailable” for unsupported surface-table columns and keeps the connection-status badge unavailable.
- Discovery pagination is over the current scoped asset list, not a production raw-finding count or 30-day window. The UI makes no “30d” KPI claim in this port.
- Current Graph data is asset-to-algorithm relationships, not the legacy graph node/edge/impact contract. No graph filter or impact endpoint is called by the UI.
- Current Integrations is a read-only fixture catalogue/source summary. Enabled state must not be described as health, and `last_run_at` alone does not represent a successful run.

### Verification still required for production data

The schema and code-level projections are now inspectable, and mock bodies are schema-validated. Production API mappings still need representative redacted live responses and an upstream adapter in the BFF. Browser and deployed route verification are also required before calling the mappings end-to-end verified. The current pilot's `demo` marker is the evidence that its values are synthetic.

---

## 7. What is not API-backed, and the defects found

| Where | Finding | Fix |
| --- | --- | --- |
| Overview, "Certs expiring in 90d" | capped at 5 (list length) | read `certificates_expiring_within_90_days` |
| Overview, "Cryptographic assets" hint | labels crypto assets as resources | use `resources` |
| Overview, risk bars | denominator includes unassessed assets | use `assessed_assets` |
| Overview, "x/y vulnerable" per application | denominator is loaded observations | use `assessed_assets` |
| Overview, Migration programme | session-only data | needs the migration planner API |
| Discovery KPIs | "Raw findings (30d)" is not 30 days or raw findings; "7 categories" is fixed | use `/reports/overview` `surfaces[]` and run counts |
| Discovery, Overview tab | connector matching never matches, so "0 connectors" and always "Healthy" | use `surfaces[]` (`status`, `sources`, `last_scan`) |
| Discovery, Code tab | provider and branch hard-coded | add to the GitHub connector's records or drop the columns |
| Discovery, Network and Cloud rows | click passes an `AST-` id the CryptoBOM sheet cannot find | pass the resource id and have the sheet accept it, or open by observation |
| Discovery, Cloud tab | "Rotation" shows key state; quantum badge uses spec strings the catalogue lacks | use the API's `quantum_status` on `/keys`; add rotation to the KMS connector |
| Discovery, IAM and Infrastructure | no data at all | needs IAM and infrastructure connectors |
| Discovery, Correlation | Reject offered for groups the API will refuse; no Reopen | read `can_reject`, add Reopen |
| Graph | only the first 200 nodes, `truncated` ignored; filters and impact computed in the browser | pass `limit` and the filters; call `/graph/impact`; show a "showing 200 of N" note |
| Quantum badges on Discovery tabs | static catalogue in the UI, not the API | use `quantum_status` that `/endpoints` and `/keys` already return |
| Integrations "not built yet" | static list | keep, or move to a server-side catalogue |
