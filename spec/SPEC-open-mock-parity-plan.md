# Open mock parity implementation plan

This plan is a status-filtered implementation sequence from [the consolidated mock parity spec](SPEC-mock-parity.md) and [the Inventory and Risk read spec](SPEC-live-inventory-risk-reports.md). It includes items still absent or materially incomplete in the current app. It excludes already implemented work, including the Overview risk-distribution pie, ranked algorithm lollipop, and live BFF reads for IAM, Infrastructure, and Cloud & KMS.

The deployed mock is a visual and interaction reference. Live UI must use authorized workspace data, display unavailable data honestly, and never imply that a read-only analyst can perform admin actions.

## Phase 1 — Complete the Overview read model and page

**Status:** Implemented in the current app. Browser parity acceptance remains to be recorded.

**Why first:** Overview needs the same aggregate data used by several later pages, and its remaining gaps are mostly read-only and can be delivered without privileged workflows.

1. **Restore the mock header and metric strip.** Add a posture-specific title, workspace description, Reports and Discovery navigation actions, and the remaining metric cards: critical applications, unmapped assets, and open remediation. Add the assessed-assets denominator to vulnerable assets and use clear definitions for HNDL and certificate counts. Keep unsupported filtered links disabled or link to a valid general destination.
2. **Add posture summary interaction.** Implement an accessible deterministic summary panel from the authorized Overview payload. Provide open/close, Escape, and focus return. Do not imply conversational AI behavior.
3. **Add historical charts.** Read `/history/readiness?days=365&interval=month` and render inventory by quantum status and PQC readiness trend. Show insufficient history when fewer than two comparable points exist; do not synthesize history.
4. **Add ranked and activity panels.** Project highest-risk applications (`/risk/applications`), top-risk assets (`/risk/assets`), recent discovery activity (`/runs`), and richer certificate details. Retain upstream order, use stable UUID links, and distinguish missing values from zero.
5. **Add a migration-programme panel only with truthful data.** First show an unavailable/contract-needed state. Populate it only after project, phase, progress, ordering, and permission fields have an authoritative source. Link to Planner only if its destination and data scope are valid.
6. **Extend the BFF Overview response additively.** Bound optional reads and preserve healthy sections when a secondary read fails. Validate fields and IDs, keep live failures out of fixture fallback, and retain access gates.

**Exit checks:** populated, empty, zero, null, and failed-secondary-read states; mobile and desktop layouts; keyboard summary interaction; authorized links; accurate history and ranking order.

## Phase 2 — Finish Discovery Center read parity

**Status:** Implemented in the current app. Browser parity acceptance remains to be recorded.

1. **Add the persistent summary strip.** Define and display connected-source, running-scan, observation/resource, and awaiting-correlation counts. Agree on each numerator and time window; do not label heterogeneous observations as findings.
2. **Complete Discovery overview cards.** Join registered connectors, configured sources and recent runs. Show real source/run states, source counts, latest activity, and only supported surface metrics. Keep IAM, Infrastructure, and Cloud/KMS fields that lack API evidence as unavailable rather than deriving rotation, HSM, or runtime claims.
3. **Add correlation review navigation and read view.** Support the canonical route, hosted static routing, API paging/filtering, selected group details, conflicts, and empty/unavailable states. Keep Confirm/Reject mutations unavailable to the reader role.
4. **Improve surface tables.** Add supported fields and readable status/UTC formatting; preserve resource UUIDs separately from observation IDs; add authorized CryptoBOM links. Use only fields present in validated API projections. Add per-column sorts only where the server contract supports them.
5. **Enrich scan history.** Show run reference, scope, connector/source context, duration, progress and safe error detail where the API supplies them. Clearly label processed records and newly created assets; neither is a policy finding count.
6. **Keep scan wizard and retry actions non-operative for live reader sessions.** If parity requires the mock flow before admin authorization exists, provide an isolated and clearly labelled demo. Implement live test/run/retry only after per-request admin authorization and polling contracts are in place.

**Exit checks:** direct and legacy URLs, paging, hosted routes, partial upstream failures, API totals rather than capped list counts, duplicate observations, unsupported fields, and reader mutation denial.

## Phase 3 — Expand Reports from two downloads to six cards

**Status:** Implemented in the current app. Remediation download remains disabled because there is no approved bounded all-status API contract; browser and downloaded-artifact acceptance remains pending.

1. Preserve the existing CBOM JSON and certificate CSV downloads; verify them against populated data.
2. Add **Executive PQC readiness (Markdown)** from Overview and ranked applications, with evidence date/scope and explicit unavailable sections.
3. Add **Application risk register (CSV)** with complete paging, unassessed rows, formula-safe output, and only authorized owner/sensitivity fields.
4. Enrich **Certificate Expiry & Algorithm (CSV)** with issuer, key size, application, days left, and reported quantum status when supplied by typed API fields. Version the artifact if existing column compatibility requires it.
5. Add **Remediation status (CSV)** only after all-status semantics and complete export data are available. Otherwise label it as a bounded summary and omit unsupported details.
6. Add an **Evidence inventory (Markdown)** for dated report artifacts and coverage limitations. Keep regulatory mappings and completion claims unavailable until a reviewed obligations-to-evidence contract exists.
7. Restore the mock's six-card order and responsive layout. Keep per-card cancellation, duplicate-click protection, pending/success/error states, safe filenames, MIME types, byte/row/deadline limits, and no-store behavior.

**Exit checks:** inspect downloaded contents and metadata; test CSV formula inputs and escaping, Markdown punctuation, paging/completeness, null versus zero, permission failures, cancellation, timeouts, and over-limit results.

## Phase 4 — Complete Integrations catalogue and operational status

**Status:** Implemented in the current app. Browser parity acceptance remains to be recorded.

1. Add the mock's category filter and explicit connector-type-to-category mapping, including a stable fallback for unknown connector types. Preserve registered connectors separately from configured source instances.
2. Enrich connector cards with configured-source counts and a mixed-source state summary. Do not infer connection health from an enabled schedule.
3. Enrich the configured-source table with role, schedule, next run, latest run state, and timestamps when authorized API projections contain them. Distinguish no source, never run, active, completed, partial, failed, and unavailable.
4. Show safe error classes only when validated backend evidence supports them. Do not expose source config, credentials, rejected payloads, or raw provider errors.
5. Keep Connect, Re-authenticate, Sync, and Disconnect unavailable to the reader role. A later admin feature requires approved identity-to-role mapping, per-source authorization, CSRF, audit attribution, safe credential handling, and real job/run status.

**Exit checks:** category filtering and reset behavior; zero/multiple source instances; mixed outcomes; missing/unmapped connector types; timestamps; sensitive-field exclusion; reader mutation denial.

## Phase 5 — Close Inventory and Risk destination gaps

**Status:** Implemented in the current app. Browser parity acceptance remains to be recorded.

1. Restore the mock's CryptoBOM tab row. Wire Applications to the paged application-risk read and asset categories to the existing inventory read. Keep Unmapped and Asset history visible with explicit unavailable explanations until their API contracts exist.
2. Provide server-side application/type facets, ID/name search, quantum filtering, and paging. The Overview vulnerable-assets link uses the weak-plus-vulnerable definition.
3. Add paged application-level Risk prioritization alongside asset ranking: risk score, assessed/vulnerable counts, HNDL, readiness and business unit, with nulls preserved. Include available top-risk asset metadata and valid CryptoBOM detail links.
4. Keep unsupported facets and joins explicitly unavailable until the Platform API can provide authoritative, bounded fields.

**Exit checks:** server paging/filter totals, invalid and empty filters, unassessed applications, score order, UUID routing, feature access, and no fabricated facet values.

## Cross-cutting delivery order

1. Confirm or add typed Platform API contracts and representative fixtures for each phase before projecting new fields.
2. Extend BFF projections with explicit allowlists, bounded requests, cancellation/deadlines, and partial-result behavior.
3. Implement UI loading, empty, unavailable, partial, demo, and populated states with accessible labels and responsive layouts.
4. Run the existing tests and targeted browser acceptance for each phase; capture desktop/mobile evidence and update this plan as items ship.

## Explicitly excluded as already implemented

- Overview Risk distribution pie with assessed-asset counts.
- Overview Algorithms in use ranked lollipop chart and exposure classification.
- Live BFF reads and UI projections for Discovery IAM, Infrastructure, and Cloud & KMS.
- Existing authenticated read routes, Reports CBOM and certificate downloads, basic connector catalogue/source list, asset-level Risk view, and Crypto Graph view. The plan above only includes their remaining parity gaps.
