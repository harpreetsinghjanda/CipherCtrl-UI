# CipherCtrl mock parity implementation spec

Use this spec to bring the current CipherCtrl app closer to the deployed mock. Each section records the differences, implementation requirements, existing Platform API fields, missing contracts, and acceptance checks.

- [Overview](#overview)
- [Discovery Center](#discovery-center)
- [Reports](#reports)
- [Integrations](#integrations)
- [Overview database fixtures](SPEC-overview-database-fixtures.md)

Implement the read-only work within the existing Cognito session, feature gates, and workspace reader permissions. Keep privileged scan, source-management, and correlation actions unavailable until their authorization and backend requirements are approved.

## Overview

### Goal and scope

Bring the authenticated `/overview` page up to the mock’s component and interaction coverage using the current Next.js shell, BFF session and authorization, and live Platform API contracts. Use the mock for layout and interaction intent. Live values must come from the configured workspace. Keep existing same-origin routes and preserve working links, access checks, and page states. This spec covers Overview and the minimum destination support required for its links.

**Reference:** [Deployed mock Overview](https://d2i85dyuw8939e.cloudfront.net/). Its main-content text matched the workspace prototype export `../project/out/index.html`. The prototype route and component source were used to inspect chart behavior and link targets. The target comparison uses the current route, component and BFF source. Interactive browser and viewport review remains part of acceptance.

The earlier port brief specified five metrics and four breakdown widgets. This spec extends that Overview scope. [Earlier port brief](../docs/frontend-port-handoff.md) · [Current Overview](../components/analyst/overview.tsx) · [BFF Overview](../apps/bff/src/overview.ts)

### Header and metrics

Restore a posture-oriented title, a compact workspace description, and the header action group. The mock puts eight metrics in a two-column mobile grid and four-column desktop grid. Apply the current app’s card, theme, link, and focus conventions.

| Mock element | Current gap | Implementation contract |
| --- | --- | --- |
| Title and organisation description | Current header is generic. | Use “Post-quantum readiness overview” with the API’s workspace display name when supplied. Keep a generic description when it is absent. |
| Summarize posture | Missing. The mock opens an assistant with a preset executive-summary prompt. | Provide a deterministic summary panel based on the authorized Overview payload. Name the measures, identify missing data, and link only to authorized destinations. The panel needs accessible open, close, Escape, and focus return. A conversational assistant or live model requires its own approved contract. |
| Executive report | Reports is reachable through cards only. | Add a header action to the authorized `/reports` page. The mock action is navigation. |
| Run discovery | Missing. The mock action navigates, with no scan mutation. | Add the authorized link to `/discovery/overview`. Label it “Discovery Center” if the destination only supports reads. |
| PQC readiness score | Value exists. The mock has a 90-day change hint. | Use `OverviewOut.pqc_readiness_score`. Derive change in percentage points only from comparable non-null snapshots with documented date coverage. Otherwise give a history availability hint or omit the change. Keep Reports link. |
| Cryptographic assets | Value exists. The mock has a coverage percentage. | Keep `crypto_assets` as distinct crypto groups. Use separately labelled observations and resources if adding context. A coverage percentage needs a defined denominator and remains unavailable. |
| Quantum-vulnerable | Count exists. Percentage and reliable live filter are missing. | Use `quantum_vulnerable_assets / assessed_assets` when the denominator is positive and label it “of assessed assets”. This numerator includes weak and vulnerable assets. Enable a filtered link only if CryptoBOM implements that combined definition with server-side paging. Otherwise retain the authorized general Inventory link. |
| Critical applications | Missing. | Use `critical_applications` over `applications` and describe the score threshold of 80. Link to Risk only if the destination supports application risk. |
| HNDL-exposed assets | Count exists. Hint and target differ. | Use `hndl_exposed_assets` and explain the long-lived confidential data and quantum-exposed key-exchange definition. Prefer the authorized Risk destination. Preserve the existing Reports destination while Risk cannot provide a relevant view. |
| Certs expiring in 90 days | Count exists. Mock has a renewal hint and certificate shortcut. | Keep the exact `certificates_expiring_within_90_days` aggregate and the working `/cryptobom?type=certificate` link. Explain that the upstream count includes expired active certificates. |
| Unmapped assets | Missing. | Use `orphans` with “No asset link” as the definition. A link needs a supported live orphan or correlation view. |
| Open remediation | Missing. | Use `/findings/summary` fields `open` and `resolved`. Render the resolved count with its actual scope. Enable a link once a live, authorized Remediation view is available. |

### Charts, lists, and layout

Use the mock’s desktop sequence and column widths as a guide. Stack panels in reading order on narrow screens. Keep the current findings-by-severity breakdown labelled as findings if it stays on the page, since the mock’s risk distribution measures assessed resources.

| Mock panel | Current gap | Implementation contract |
| --- | --- | --- |
| Inventory by quantum status | Current bars show a single snapshot. The mock shows two series over 12 months. | Use `/history/readiness?days=365&interval=month`. Plot `points[].quantum_vulnerable` and `quantum_safe`, with labels that match the backend’s weak/vulnerable and hybrid/resistant definitions. Keep snapshot bars as separately labelled current data if helpful. |
| Risk distribution | Current panel charts finding severity. The mock shows composite asset risk with a pie and linked percentage legend. | Use `assets_by_risk` and `assessed_assets`. Show counts and percentages by severity. Distinguish zero assessed assets from missing data. Link a severity only after a live server-side assessed-resource severity filter exists. |
| PQC readiness trend | Missing. | Use `points[].readiness` from the same history request, with a 0–100 percent scale and gaps for null points. For both trends require enough real points to draw a line. Show insufficient history for fewer than two comparable points. Never backfill synthetic history. |
| Highest-risk applications | Missing. Current Risk page lists assets. | Read `/risk/applications?limit=6`. Use UUID, name, business unit, `vulnerable_assets / assessed_assets`, HNDL, readiness meter, and severity/score. Preserve null risk/readiness as unavailable. Provide a View all link and application row links once an authorized Risk destination supports them. |
| Algorithms in use | Current horizontal bars include counts. The mock adds a top-ten caption, axis ticks and exposure legend. | Preserve the upstream rank and distinct resource counts. Project `quantum_status` explicitly. Mark weak/vulnerable as exposed and distinguish unknown from known statuses. Add a visible legend and count scale. Keep long names readable and zero distinct from null. |
| Top-risk assets | Missing. | Read `/risk/assets?limit=5`. Use name, `top_use` and optional key size, application, severity, and score. Use each UUID in the authorized `/cryptobom/{id}` link. Keep API rank order and avoid joins to arbitrary observations. |
| Expiring certificates | Current list has name and readable UTC expiry. The mock also has a 90-day subtitle, key/application metadata, and urgency badges. | Project `key_algorithm` and `application` where present. Use the bounded earliest-five list. If the subtitle promises a 90-day window, include only returned rows at or below 90 days. Otherwise label the list as soonest expiries. Distinguish expired, today, and unknown. Apply critical styling to expired or 30 days or fewer. Keep eligible UUID links. |
| Migration programme | Missing. The mock shows five project progress meters and phases plus a Planner link. | Reserve a truthful unavailable state if retaining panel layout. Live parity requires an authoritative project, phase, progress, ordering and permission contract plus a live Planner route. Mock mode may show explicitly labelled synthetic projects. |
| Recent discovery activity | Missing. | Read `/runs?role=discovery&limit=4`. Show newest-first source name, status, scope and relative start with an accessible absolute timestamp. Label `resources_succeeded` as processed records that created or updated assets, never as findings. Link to `/discovery/scans` if authorized. |

The companion data map discusses a Context sources panel from a different reference implementation. The deployed mock Overview has no such panel. Treat it as separate scope. [Existing mapping](../docs/ui-data-map-overview-discovery-graph-integrations.md#2-overview-)

### BFF and delivery requirements

- Extend `GET /api/overview` additively. Keep the existing fields readable by current consumers. Project new nested fields with explicit allowlists and validate upstream IDs, status values, counts, dates, and nullable fields. Use the existing Platform API client and workspace reader credential.
- Reuse the aggregate response for posture metrics, risk buckets and certificates. Bound history, application rankings, asset rankings, recent runs and findings-summary reads. Apply the existing request cancellation, deadlines and response limits. Run independent reads concurrently where appropriate.
- Keep primary Overview failure behavior. A secondary read failure must leave successful primary metrics and other healthy panels visible. The affected panel shows unavailable with an applicable retry. Keep zero, missing, empty, partial, denied, and demo states distinct. Live responses cannot silently fall back to fixtures.
- Gate every section link using current session and feature access. Preserve working full-card keyboard focus and the existing destination route contracts. Unsupported targets remain non-interactive until their destination is implemented. Keep scan creation, report generation and remediation writes outside this read-only scope.
- Validate API fields against the Platform API types and one representative test payload. Use authorized local fixture tests for visual parity and labelled demo data. For live verification use populated records or isolated contract-shaped BFF responses without private source data.

### Acceptance checks

1. A handheld layout and desktop layout render the target header, eight metrics, charts and lists in readable order in both themes. Missing features use the specified unavailable states. Charts have text equivalents and readable labels. Verify at approximately 390 and 1440 CSS pixels.
2. Fixture values include zero, null, empty, unavailable and populated responses. A failing history or recent runs request leaves successful metrics visible. Check 0%, absent readiness, a risk denominator of zero, expired and today certificates, more than five eligible certificates, and an unassessed application.
3. Exercise keyboard navigation, focus return in the summary panel, tooltip alternatives, authorized deep links, hidden unauthorized actions, and a protected-data 401. Verify the header discovery action makes no write call.
4. Verify one live or contract-shaped response for every documented source. Check the algorithm/risk legends, correct risk and remediation counts, chronological history, and resource ID link behavior. Record screenshot evidence and separately identify dependencies still blocked by product or backend contracts.

For the database dependencies and local seed scenarios, see the [Overview fixture map](SPEC-overview-database-fixtures.md).

### Source locations

- Mock route and interactions are in `../project/app/page.tsx` and `../project/components/overview/`.
- Target UI is in [Overview](../components/analyst/overview.tsx) and [shared page header and KPI cards](../components/shared/page-header.tsx). Target access and request handling is in [analyst-api.tsx](../lib/analyst-api.tsx).
- Live BFF reads are in [platform-read-models.ts](../apps/bff/src/platform-read-models.ts). Authoritative data contracts are in the sibling `CipherCtrl-Plane` repo, under `services/platform-api/app/` in `routes_reports.py`, `routes_history.py`, `routes_risk.py`, `routes_sources.py`, and `routes_data.py`.

## Discovery Center

### Goal and scope

Bring the authenticated Discovery Center up to the mock’s component and interaction coverage using the current Next.js shell, BFF session policy, and live Platform API. Deliver read-only parity first. The pilot uses a workspace reader credential, so administrator operations require a separate authorization and credential design before they can be enabled in live mode.

The [deployed Discovery Center](https://d2i85dyuw8939e.cloudfront.net/discovery/) HTML and Discovery interaction bundle matched the workspace prototype export byte for byte. The comparison uses that matching prototype source and the current application source. Browser interaction and viewport checks are part of acceptance.

### Header, navigation, and summary

| Mock feature | Current gap | Requirement and data source |
| --- | --- | --- |
| Discovery-specific description and New scan | Generic introduction and no action. | Describe supported surfaces. Show New scan in an explicitly labelled demo or when live scan capability is authorized. |
| Four KPI cards visible above all tabs | Entire strip missing. | Render a persistent, responsive strip. A failing optional summary request must leave tab content available. |
| Connected sources | No source count or state. | Join workspace `/sources` to `/connectors` by connector type and count configured discovery-role sources. Agree on the numerator. If using latest completed runs, label the numerator “Last run completed”. Keep never run, active, partial, and failed distinct. |
| Running scans | Only paged scan history. | Define which statuses count as running. `/runs` has no total. Use a new aggregate for an exact KPI, or use a clearly bounded recent list until an aggregate is available. |
| Raw findings (30d) and correlated asset hint | Missing. | The mock adds fixture row counts from heterogeneous lists. A true 30-day count needs an agreed event, time window, and aggregation contract. An alternative is to show accurately labelled observations and resources using `/reports/overview`. Keep observations, resources, crypto groups, and policy findings distinct. |
| Awaiting correlation review and tab badge | Missing. | Use the workspace-wide `counts.needs_review` from `/correlations`. Reuse it for KPI and tab badge. |
| Eight tabs in the mock | Seven current tabs. Correlation review and legacy mock query links are missing. | Add `/discovery/correlation` to Next.js and hosted static routing. Canonicalize mock URLs such as `/discovery?tab=cloud` to `/discovery/cloud-kms`. Preserve existing path routes and the paging-to-Scans redirect when no tab is provided. Make the active tab visible on mobile. |

### Overview tab and source cards

The current app already has cards for Code, Network, IAM, Cloud & KMS, Infrastructure, and PKI. The first five are whole-card links and PKI is informational. The mock also shows status/error badges, three metric cells, connector count, last sync, View findings and Scan now.

- Use `/reports/overview.surfaces[]` for backend status, source count, resources, observations, and last scan where the surface mapping is one-to-one. The API buckets include Code, Network traffic, Endpoints, Cloud, Binaries, and Filesystems. Combined buckets need explicit definitions and deduplicated resources and sources. A PKI card can use a clearly labelled certificate count from `/certificates.total` if its scope matches. IAM and Infrastructure may remain unavailable.
- Use source/run information for individual source state. The API provides `last_run.status` and timestamps. Schedule enablement alone is insufficient to mark a source healthy. Distinguish no source, never run, partial, failed, and unavailable.
- Use accurate metric labels. Findings by surface need a compatible measure from the Findings API. Vulnerable assets per card need an authoritative per-surface aggregate with resource deduplication and a documented exposure definition. A bounded list or catalogue estimate cannot populate those counts.
- Restore visible navigation to supported tabs. When adding an authorized Scan now action, avoid nested interactive controls. Prefill source or surface if supported. Keep PKI informational until a destination is defined.

### Surface tabs

The target already provides bounded server paging and status messages. The mock adds formatted secondary information, badges, per-column sorting, responsive priorities, and row drill-down. Use typed optional projections and keep the existing paged response compatible. Expose global sorts only when supported upstream. Reset offset on sort changes and retain deterministic tie ordering.

| Tab | Existing live projection | Missing fields, formatting, and interaction |
| --- | --- | --- |
| Code | `/observations?surface=Code` provides resource name, location, algorithm, and categorical confidence. | Preserve `asset_id` as the resource UUID and use the observation ID as a distinct row key. Add the asset detail link. Join by validated UUID for application when a bounded enrichment or dedicated projection is available. The upstream `method` may be shown under “Method”. Exact API symbol, provider, branch, language, and observation-level quantum status need explicit typed data or an approved transform. Keep confidence categorical unless a percentage is supplied. Allowlist evidence fields before exposing location enrichment. |
| Network | `/endpoints` provides endpoint name, application, protocol, cipher suite, key exchange, signature, and certificate key. | Use `host`, `port`, optional `ip_address` and `environment` in the endpoint cell. Use `tls_version` for the TLS badge, with textual status and no false green for unknown versions. Keep endpoint-projected `certificate_key` and `signature_algorithm`. The resource `quantum_status` applies to the whole asset. A key-exchange badge requires per-use status. Link by endpoint asset UUID. Live coverage is TLS. |
| Cloud & KMS | `/keys?type=kms_key` provides name, application, key spec, and quantum status. | Add `region` when supplied and show the reported quantum badge. Provider/service, rotation and HSM-backed status need authoritative typed fields. Key state, origin and key spec do not prove rotation or backing. Link by KMS asset UUID. |
| IAM | Column headings exist. Live route returns unavailable. | The mock shows provider, protocol, signing algorithm and size, federation, token lifetime, application and quantum badge. A live implementation needs an IAM source and typed API contract with linkable IDs. |
| Infrastructure | Column headings exist. Live route returns unavailable. | The mock shows workload/host, kind, OS, library/version, support state, protocols, runtime evidence and application. CMDB context is insufficient to populate runtime cryptography evidence. Require a supported data source and typed API contract. |

Use `/cryptobom/{uuid}` for authorized drill-downs. Keep a keyboard-operable link in the primary cell. Observation references such as `OB-…` are row identifiers. Keep long repository paths, endpoint addresses, and resource names readable at narrow widths.

### Scan History

Retain current server pagination, source/surface, trigger, UTC start and finish, and record, quarantine and error counters. Extend `GET /api/discovery/runs` additively from `/runs` for the missing mock fields.

| Mock gap | Implementation contract |
| --- | --- |
| Scan reference, connector and scope | Show a readable run UUID with the full value accessible. Show source name and surface, and join scoped source metadata by `source_id` if adding connector display name. Project `scope`. Distinguish context and discovery roles. |
| Duration, progress and terminal state | Use `duration_seconds`, `progress.stage`, `handled`, `expected`, and nullable `percent`. Unknown progress is indeterminate. Use distinct status badges. |
| Error details, “Findings” and “New” | Project a safe operational error message or count. Keep raw rejected record payloads server-side. Use `assets_created` for New assets and `resources_succeeded` for processed records that created or updated an asset. Those records do not represent a policy finding count. |
| Retry and extra sorts | Mock retries failed/partial runs. Enable only under the scan mutation contract below. Keep newest-first paging with stable upstream ordering. Additional sortable columns need server sort support or a clearly labelled current-page sort. |

### Correlation review

Add a read-only list and detail view. Use `GET /correlations` with `status`, `limit` and `offset`, and use `GET /correlations/{uuid}` if a separate detail read is needed. Use API totals and default to Needs review. Display human reference, title, status, match type, confidence score, and record/conflict counts. Treat confidence as a match score. Present the selected group’s proposed application, source records, match evidence, conflicts, and possible duplicates. Reset invalid selection after filter or page changes, and distinguish an empty list from an unavailable request.

The mock’s Confirm and merge label overstates the API. Confirm records a decision. Reject applies only to eligible derived matches with `can_reject`. The API supports reopening a decision and returns conflicts for invalid transitions. Keep mutations unavailable to the pilot reader. If an admin workflow is approved, implement the actual semantics with optional bounded notes, audit, refreshed counts, and stale-decision handling.

### Scan wizard and actions

The mock opens a six-step dialog from New scan and Scan now. It includes Source, Connector, Authentication, Scope, Policy, and Review, followed by progress, counters, background dismissal, and completion. Connection verification, scan state, progress, and retry are simulated.

- An explicitly labelled demo may reproduce those states in isolation without sending live requests.
- Live support needs an admin-approved BFF path and per-request authorization. `POST /sources/{id}/test`, `POST /sources/{id}/run`, and source creation/update require administrator access. Keep button visibility and server enforcement aligned. Never upgrade the workspace reader key.
- First live slice should select an existing configured source and show its real scope. Test returns a job ID with status at `GET /jobs/{id}`. Run returns a run ID with status at `GET /runs/{id}`. Handle queued, collecting, processing, terminal success or failure, active-run conflict, and safe retries. Cancel polling on navigation or session expiry and keep it bounded. Background dismissal closes the dialog while the run continues.
- Editable scope, Deep inspection, Continuous monitoring, and policy selection must come from registered connector capabilities, validated config, and scheduler/policy contracts. A source schedule change is distinct from a one-off scan. Do not expose fake successful steps, hard-coded policy, or stored credentials.

### Implementation and acceptance

1. Keep the existing Discovery routes and session/feature checks. Add read models for summary, source cards, and correlation inside the Discovery domain. Reuse the workspace API client and labelled fixture mode. Allowlist new response fields. Keep source config, credentials, raw rejected payloads, and sensitive evidence server-side. Preserve independently successful panels when optional upstream calls fail.
2. Implement routes, responsive composition and links first, then live reads and keyboard operation. Track unsupported live fields and admin workflows explicitly. The [mapping spec](SPEC-ui-bff-data-mapping.md) and [live read contracts](SPEC-live-inventory-risk-reports.md) describe the baseline.
3. Test direct URLs, legacy tab and pagination parameters, reloads, unsupported tabs, mixed successful/failed panels, and navigation to a valid CryptoBOM asset UUID. Verify hosted static routing for Correlation review as well as local routing.
4. Verify empty, partial, unavailable, zero, pending, failed and successful data. Include duplicate resource IDs with distinct Code observation IDs, TLS without version, KMS without rotation information, a run with unknown percent, and a correlation group with conflicts. Confirm counts do not come from capped page lengths.
5. Check desktop and mobile in both themes, keyboard-only tab/row/dialog control, visible focus, back/forward, cancellation, and readable table content. Verify readers cannot start, test, retry, or change scans or correlations. If approved admin mutations ship, test their permissions, duplicate submission, 409 handling, polling, and audit separately.

### Source locations

- Mock source is in the sibling workspace under `../project/components/discovery/`, with shared table behavior in `../project/components/shared/data-table.tsx`.
- Current implementation is in [Discovery](../components/analyst/discovery.tsx), [run projection](../apps/bff/src/discovery-runs.ts), and [live read models](../apps/bff/src/platform-read-models.ts).
- Platform API contracts are in the sibling `CipherCtrl-Plane` repo under `services/platform-api/app/`, especially `routes_reports.py`, `routes_sources.py`, `routes_inventory.py`, `routes_views.py`, and `routes_correlation.py`.

## Reports

### Goal and scope

Expand the authenticated Reports page from two downloads to the six report cards shown in the [deployed mock](https://d2i85dyuw8939e.cloudfront.net/reports/). Preserve the current server-generated CBOM and certificate downloads. Generate new artifacts from validated, authorized workspace data. Show a clear unavailable state for reports blocked by a missing contract or permission.

**Implementation status:** The six-card UI and the supported CBOM, executive readiness, application risk, certificate, and evidence inventory downloads are implemented. The original certificate CSV remains available alongside the versioned enriched CSV. Remediation status is visibly unavailable until an approved all-status export contract exists. Browser and downloaded-artifact acceptance is pending.

The deployed Reports HTML and its download interaction bundle match the workspace prototype export byte for byte. The gap analysis compares that matching source with the current UI, BFF and Platform API source. Browser rendering and downloaded-file checks are acceptance tasks.

### Page and download behavior

The mock has a one-, two-, and three-column card grid, with format-specific icons, visible format labels, descriptions, and a consistent Generate & download action. The current page uses a one- or two-column grid, simple panels and format-specific download buttons. Restore the six-card ordering and responsive layout, using existing UI components and format labels. Use accurate descriptions for live and unavailable reports. Avoid suggesting that every artifact meets an audit or compliance standard.

Keep the current per-card pending, success, and retryable error states and accessible action labels. Preserve request cancellation and duplicate-click prevention. A successful response means “Download started”. An attachment may be produced on demand without creating persistent report history. The mock does not have report history, scheduling, filters, previews, or PDF output.

### Report gaps and data contracts

Platform API paths in this table are relative to `/v1/workspaces/{workspace}`.

| Mock report | Current behavior | Implementation contract |
| --- | --- | --- |
| CycloneDX CBOM · JSON | Live `GET /api/reports/cbom` reads `GET /cbom` and validates the CycloneDX 1.6 envelope. | Keep `cipherctrl-cbom.json` and the authoritative server artifact. Verify metadata, component identity and schema using a populated fixture. Treat the mock's synthetic risk properties and PQC levels as reference-only. Do not copy or infer them. |
| Executive PQC readiness · Markdown | Missing. | Add a proposed `GET /api/reports/executive-readiness` attachment named `executive-pqc-readiness.md`. Read `/reports/overview` for workspace name, readiness, crypto asset count, vulnerable resources, critical applications, HNDL and certificate count. Use `/risk/applications?limit=5` for ranked applications. Separate unlike count units. Preserve null readiness. Use the date/scope of the evidence. A single discovery coverage percentage and migration progress need approved definitions and sources. Until then omit those sections or mark them unavailable. |
| Application risk register · CSV | Missing. | Add a proposed `GET /api/reports/application-risk` attachment named `application-risk-register.csv`. Page `/risk/applications` across the workspace, using authoritative total and IDs. Include application, business unit, risk score, severity, assessed/vulnerable assets, HNDL, readiness, sensitivity, and business/technical owners as authorized. The mock describes sensitivity but omits it from the CSV. Include an explicit column if approved. Include unassessed applications with blank score and readiness. |
| Certificate expiry & algorithm · CSV | Live `GET /api/reports/certificates` pages `GET /certificates?state=all` and produces five columns. | Preserve the original `cipherctrl-certificate-expiry-algorithm.csv` download and its five-column schema. The Reports card also offers `/api/reports/certificates-v2`, which appends issuer, public key size, application, `days_left` and reported `quantum_status` when the typed certificate rows supply them. Keep public key and signature algorithms separate. Preserve UTC expiry, null expiry and signed days left. |
| Remediation status · CSV | Missing. | Add a proposed `GET /api/reports/remediation` attachment named `remediation-status.csv`. Use `/findings` for ID, title, application, severity, workflow status, effective owner, due date, and ticket count. Explicitly define open-only versus all statuses and include resolved/exception cases when the report promises all. The backend defaults to open. Ticket keys and validation evidence are in `/findings/{id}`; for a whole-workspace export prefer a dedicated bounded bulk projection. Otherwise label the download as a summary and omit those detail fields. A count must never be shown as a ticket identifier. |
| Regulatory evidence pack · Markdown | Missing. | An evidence inventory can cite the generated reports, dated data, coverage limits, and gaps. Regulatory mappings and assessment claims require a versioned, reviewed obligations-to-evidence contract, scope, and ownership. The mock’s static “Complete” and deadline statements are outside that contract. Keep full regulatory mapping unavailable until approved. Demo content must be explicitly labelled. |

### BFF implementation

- Keep Reports routes under the Inventory domain and existing Reports navigation/authorization gate. Apply field-level policy to owners, linked tickets, and validation notes before including them. The browser continues to use same-origin BFF routes and never receives upstream credentials.
- Reuse the report attachment handler and Platform API client. Generate Markdown and CSV on the server. Escape Markdown data structurally, and use formula-safe CSV output for every new or enriched CSV. Return the expected MIME type, a safe attachment filename, `Cache-Control: no-store`, and the existing public error envelope.
- Bound page size, total rows, elapsed time, and bytes. Current attachments use a seven-second deadline and 1 MiB cap. The certificate adapter also limits downloads to 2,000 rows. Fail explicitly when requirements for a complete export cannot be met. Avoid silently returning the first page under an “all” claim. Use stable ordering and reject observed duplicate IDs or inconsistent totals rather than claiming completeness. Large asynchronous exports need a separate contract.
- The Platform API supports stored `POST /exports` and later download for several CSV kinds. Those exports create persisted artifacts and audit records, and their fields are not identical to the mock reports. Keep that workflow separate unless scope, user attribution, authorization, retention and output layout are approved.
- Keep optional enrichment unavailable when its source is missing. A failure in a required source must not produce an apparently complete report. Live mode must not fall back to mock arrays. For executive and evidence Markdown, identify unavailable sections explicitly if a useful partial artifact is allowed.

### Database fixtures for acceptance

The BFF reads PostgreSQL through the Platform API. Seed the configured local workspace and persist it using `DEV_PGDATA`. Use the [Overview fixture map](SPEC-overview-database-fixtures.md) for assets, algorithms, applications, findings and readiness history. Certificate enrichment comes from certificate asset attributes, linked algorithm uses and computed asset risk. Remediation detail uses `finding_tickets` and `finding_validations` linked to the finding. Include a certificate with absent expiry, an expired certificate, an unassessed application, and open/resolved/excepted findings with and without ticket/evidence rows. Use multi-page fixtures to verify completeness.

### Acceptance checks

1. Verify six cards in mock order at desktop and mobile widths in both themes. Every card exposes its format, supported scope, and available or unavailable action. Existing two downloads still work.
2. Open and inspect the downloaded JSON, CSV and Markdown. Check exact filenames and MIME types, optional blanks versus zero, Unicode, commas, quotes, multiline values, spreadsheet formula inputs, and Markdown punctuation. Verify all authorized rows across pages and ensure output omits unapproved sensitive data.
3. Exercise loading, duplicate clicks, navigation cancellation, inaccessible Reports, session expiry, timeout, malformed upstream data and over-limit results. Denied requests must stop before upstream reads. A failing download must leave the other cards usable.
4. Verify that live regulatory claims and migration figures remain unavailable until their contracts are accepted. Verify demo downloads are visibly labelled and isolated from live data.

### Source locations

- Mock source is in the sibling workspace at `../project/app/reports/page.tsx`.
- Current implementation is in [Reports UI](../components/analyst/reports.tsx), [attachment handler](../apps/bff/src/report-attachment.ts), [certificate CSV](../apps/bff/src/certificate-report.ts), and [live read models](../apps/bff/src/platform-read-models.ts).
- Platform API contracts are in the sibling `CipherCtrl-Plane` repo under `services/platform-api/app/`, especially `routes_data.py`, `routes_views.py`, `routes_risk.py`, `routes_reports.py`, `routes_triage.py`, and `routes_exports.py`.

## Integrations

### Goal and scope

Bring the authenticated Integrations page up to the mock’s catalogue, filtering, and operational status coverage. Retain the current distinction between registered connector types and configured workspace sources. Deliver read-only parity using the existing Cognito session and workspace reader key. Source administration and provider workflows require separate authorization and contracts.

The [deployed Integrations page](https://d2i85dyuw8939e.cloudfront.net/integrations/) HTML and interaction bundle both match the workspace prototype export byte for byte. The comparison uses that matching source and the current application source. Interactive browser and viewport checks are acceptance tasks.

### Page and data gaps

| Mock feature | Current behavior | Implementation requirement |
| --- | --- | --- |
| Header and category filter | Generic read-only header. No filter. | Add a labelled Category filter with All as the default. Group and filter the registered catalogue consistently. Persist the selection in the URL or define a stable reset on reload. Keep source records findable when filtering the catalogue. Describe available discovery and context capabilities accurately. |
| Eight category groups and provider catalogue | Current connector cards group by upstream surface. The mock lists 25 synthetic provider cards under Code repositories, Cloud platforms, IAM platforms, Network discovery, PKI and certificate management, KMS and HSM, ITSM, and DevOps and CI/CD. | Use registered connector manifests as the live catalogue. Define an explicit type-to-category map for known connectors and a fallback for unknown ones. Platform API surface and role are separate fields. A true multi-category tag scheme requires an agreed mapping. Treat mock-only providers as demo or explicitly unavailable. |
| Connector identity, description, and status badge | Name, description, generic Plug icon, and version are present. No operational badge. | Add readable initials or a mapped icon and keep the live version. Group configured sources by exact `source.connector_type === connector.type`. A connector can have zero, one, or several sources. Show configured source count and, if useful, a state breakdown at type level. Present each source’s real status separately. |
| Not configured, connected, syncing, and error states | Source table shows Enabled or Disabled and one timestamp. | Keep schedule enablement distinct from run status. Project the latest run’s status and timestamps. Use explicit labels for no source, never run, queued, running, processing, completed, partial, failed, and unavailable. A completed run establishes that run’s outcome, not ongoing connection health. Define a mixed-source treatment so one successful source cannot hide another failure. |
| Last sync and asset totals | Current table shows `last_run_at`. Cards have no totals or sync history. | Label latest activity and last successful run as separate concepts. `last_run.finished_at` is useful when that run completed. If the latest run failed, a last-successful value needs an authoritative lookup or summary. Use readable relative time with an absolute timestamp available. A connector asset count requires a source-scoped, deduplicated asset aggregate. Do not substitute `record_count`, `resources_succeeded`, `assets_created`, or a capped list length. |
| Error detail | No error banner. Mock always labels Error as expired credentials. | Show a safe message based on a validated error class or a generic failure with a route to permitted run history. The current nested `last_run` lacks the error reason. Use an allowlisted status projection or a dedicated run detail read. Claim expired credentials only when backend evidence says so. |
| Configured source table | Current app already has a separate source table. Mock puts state and actions on provider cards. | Preserve source names, connector identity, schedule state and last activity. Enrich rows with role, latest run state, schedule, or next run when supplied and authorized. Use source UUIDs for row links and actions. Do not collapse multiple source instances into one provider record. |

### API projections and backing data

- Keep `GET /api/integrations/sources` under the existing Integrations domain and session/feature gates. It currently combines workspace `GET /connectors` and `GET /sources`. Extend the response additively. Use manifest `type`, `version`, `display_name`, `description`, `surface`, `role`, and narrowly selected capability metadata. Do not return full connector schemas in the read-only list.
- Project source UUID, name, `connector_type`, `connector_name`, `role`, `enabled`, `cron`, `next_run_at`, `last_run_at` and selected `last_run` fields as needed. Versions and connector descriptions remain authoritative. Do not expose source config, stored credentials, raw rejected payloads, or sensitive provider errors.
- The API reads shared `public.connector_manifests` and workspace `sources` and `scan_runs` for the catalogue and source summary. Optional run statistics come from `/runs?source_id={uuid}` or `/runs/{uuid}`, which also reads `raw_observations`. Context-role sources such as ServiceNow CMDB provide application/server context. Treat ticket creation and CI/CD integrations as separate capabilities.
- Keep null and empty distinct from errors. If one upstream list can be shown independently, define explicit partial sections with retry. Never substitute demo rows on live API failure. Preserve bounded payload, deadline, cancellation, and existing public BFF errors. Share source-state semantics with the [Discovery Center](#discovery-center).

### Connect, re-authenticate, sync, and disconnect

The mock actions change client-side status and show a toast. The Platform API has real source operations, but the BFF’s workspace reader key cannot invoke the administrator endpoints. Keep those actions unavailable in live reader mode. An explicitly labelled demo may reproduce the simulated flow without calling the live API.

| Mock action | Live operation and required behavior |
| --- | --- |
| Connect | `POST /sources` creates a named source instance for a registered connector. An approved admin workflow should validate config and credential inputs against the selected manifest and handle duplicate names and validation errors. The connector type is distinct from the created source. Creating a source does not prove a connection works. |
| Re-authenticate | `PATCH /sources/{id}` can replace stored credentials. `POST /sources/{id}/test` queues a test and `GET /jobs/{id}` reports its result. Credential fields remain write-only and out of logs, browser storage, errors, and responses. Real provider OAuth requires a provider-specific contract. |
| Sync now | `POST /sources/{id}/run` queues a run. Show Queued after acceptance and poll `GET /runs/{id}` within a deadline. Use real terminal status, handle active-run `409`, prevent duplicate submission, and cancel polling on unmount or session expiry. For a discovery source, label the action Run now if clearer. |
| Disconnect | Agree the desired operation first. `PATCH /sources/{id}` with `enabled:false` disables the schedule. It does not remove the source or stored credentials. `DELETE /sources/{id}` removes the source, stored credentials, and its runs while keeping discovered assets. Deletion requires distinct wording and confirmation. Neither operation implicitly revokes credentials at the provider. |

Before live admin actions ship, define identity-to-role mapping, per-action and per-source authorization, workspace ownership, CSRF, audit attribution, request validation, and safe retries. Preserve the existing reader key’s scope. Do not invent provider OAuth callbacks or imply unsupported external remediation integrations.

### Implementation and acceptance

1. Build category filtering, responsive card layouts and a source table that preserves current read-only behavior. Keyboard users can change categories, reach row links, and identify status without relying on color. Verify narrow and desktop widths in both themes.
2. Seed a disposable Platform API workspace with a registered connector with no source, two sources attached to one connector type, a never-run source, a disabled schedule, and completed, partial, and failed runs. Include a context source. Verify the name/role joins, mixed state presentation, UTC timestamps, and no fabricated provider or asset totals.
3. Test missing and unexpected manifest fields, an unmapped connector category, empty lists, upstream timeout, malformed data, and session expiry. Verify the BFF excludes sensitive configuration, credentials, and raw run payloads.
4. Verify unauthorized users cannot access the route or call any mutation. If separately approved admin actions are implemented, verify permission/CSRF failures, validation failure, duplicate names, credential replacement, queue conflicts, test failures, schedule disable versus delete, and audit results. No reader or demo action may submit a live mutation.

### Source locations

- Mock UI and state are in sibling `../project/app/integrations/page.tsx`, `../project/lib/ops.ts`, and `../project/lib/store.ts`.
- Current implementation is in [Integrations UI](../components/analyst/integrations.tsx), [BFF projection](../apps/bff/fixture/integrations.ts), and [live read models](../apps/bff/src/platform-read-models.ts).
- Platform API contracts are in sibling `CipherCtrl-Plane/services/platform-api/app/routes_sources.py` and `schemas.py`. The [existing data map](../docs/ui-data-map-overview-discovery-graph-integrations.md#5-integrations-integrations) provides additional context.
