# Overview API and PostgreSQL fixture map

Scope covers the current Overview and every upstream read proposed in the [Overview section of the parity spec](SPEC-mock-parity.md#overview), plus its existing Inventory drill-down. It inventories the SQL dependencies for these paths. All endpoint paths below are relative to `/v1/workspaces/{workspace}`.

## Request and schema boundaries

In live mode the UI calls `GET /api/overview`. The BFF currently reads only `/reports/overview` for that page. It projects a subset of the upstream response. The extra history, risk, remediation, and discovery reads listed below are parity work. Seeding their tables makes the corresponding Platform API responses testable now. The missing Overview components render those responses once their BFF and UI mappings are implemented.

Workspace rows live in the PostgreSQL schema named by the slug, normally `"default"` locally. Every scoped read checks `public.tenants` and uses the selected workspace’s search path. The BFF reader credential is checked against the tenant’s `api_keys` and can update its `last_used_at`. Platform API browser or Swagger login uses the tenant’s `users` and `sessions` instead. Cognito and the BFF’s DynamoDB auth records are separate. Create a reader key through the Platform API. Keep the same `DEV_PGDATA` directory across local stack restarts so the key and fixtures persist.

## SQL dependencies by endpoint

Unqualified tables in this section are tenant tables unless marked `public`. Common auth and workspace tables above apply to every row.

| Operation | Tables read | What a fixture changes |
| --- | --- | --- |
| `GET /reports/overview` | `assets`, `asset_algorithms`, `asset_links`, `applications`, `findings`, `sources`, `scan_runs`, `readiness_snapshots`, `system_state`, `public.algorithms`, `public.connector_manifests` | Crypto groups, resources and observations, risk and readiness, expiry, findings, orphans, coverage, context-source summaries and history start. Risk reads `system_state.risk_model` by key. Workspace metadata also reads the `retention` key. |
| `GET /history/readiness` | `readiness_snapshots`. Also `applications` when filtering by application UUID. | Workspace history selects rows with `application_id IS NULL`. Monthly queries return the last snapshot in each month. |
| `GET /risk/assets`, `GET /risk/assets/{id}`, `GET /risk/applications`, `GET /risk/summary` | `assets`, `asset_algorithms`, `applications`, `system_state`, `public.algorithms` | Scores and classifications are calculated from asset uses and context at read time. There is no separate current risk-score table. |
| `GET /findings/summary` | `findings`, `assets`, `finding_tickets` | Workflow status counts, open, resolved, unowned, overdue, and ticketed totals. A direct finding insert also needs a valid `policies` foreign key. |
| `GET /runs?role=discovery&limit=4` | `scan_runs`, `sources`, `raw_observations`, `public.connector_manifests` | Source, role/surface, status, scope and timing. Processed records are counted from `raw_observations`. Changing only `scan_runs.record_count` does not change `resources_succeeded`. |
| `GET /assets`, `GET /assets/{id}` | List uses `assets`, `findings`, `asset_algorithms`, `public.algorithms` and the risk dependencies above. Detail also reads `asset_links`, `sources`, `policies`. | Inventory link targets, algorithm uses, related assets and finding details. Links must use real `assets.id` UUIDs. |

There is no live Overview migration-programme API or table contract. The posture summary interaction can use the authorized Overview payload. Neither needs a synthetic database table to test the current scope.

## What to seed for each datapoint

| Datapoint | Fixture recipe and expected result |
| --- | --- |
| Inventory counts, Code rows and algorithms in use | Ingest fixture sources or insert an active resource in `assets` and non-`practice` `asset_algorithms` linked to an existing `sources.id`. Use matching `public.algorithms` catalog entries when available. Put two uses of the same algorithm, size and role on separate resources to verify two resources and observations but one crypto group. Code Discovery requires `surface = 'Code'`. Algorithm chart counts distinct resources per name. |
| Readiness, exposure and asset risk | Include active, non-stub assets with exposed RSA key exchange and known safe or hybrid uses on **different** resources. Add an active resource with no uses for an unassessed control. Preserve the difference between no assessed assets and 0% readiness. Risk distribution counts assessed assets rather than findings. |
| HNDL and critical applications | Add a named `applications` row, then associate the resource through `assets.attributes.application` or `attributes.inherited.application`. Set a long confidentiality requirement of at least seven years and use a vulnerable key exchange. Critical application scores are derived from associated asset scores. Vary application criticality, sensitivity, exposure, complexity and expiry inputs, then verify the 80-point threshold through `/risk/applications`. Include a second application with no assessable assets to get null risk/readiness. |
| Certificates | Use active non-stub `assets` with `type = 'certificate'` and `attributes.not_after` in UTC `YYYY-MM-DDTHH:MM:SSZ`. Include expired, today, +15, +45, +90, and +91 days, plus missing expiry. Add a `signature` algorithm use to exercise key metadata and an application attribute to exercise the subtitle. Seed more than five eligible certificates to prove the count can exceed the five returned rows. |
| Unmapped assets | Leave one active non-stub crypto asset without any inbound or outbound `asset_links`. Link a control asset with a valid relation such as endpoint `presents` certificate. The current orphan SQL checks links and excludes hosts/applications. An owner or application value alone does not exclude an asset from the orphan count. |
| Findings and remediation | Use findings on real assets with a valid policy. Cover critical/high open findings with different open workflow statuses, one resolved row with `resolved_at`, and one each of accepted risk and false positive using state `excepted` plus `exception_kind`. Add a `finding_tickets` row only when testing ticketed totals. Finding severity is independent of the risk distribution. |
| Recent discovery | Run two or more discovery fixture sources. For direct SQL, use a registered discovery manifest and its source, realistic `scan_runs` scope/status/timestamps, and `raw_observations` linked by `run_id` for processed or failed counts. Include a context run as a control that should be excluded by `role=discovery`. Avoid inserting pending raw records for presentation-only cases because the orchestrator can claim them. |
| Historical charts | Insert workspace snapshots in separate UTC months to test month aggregation. Include a zero, a null-readiness point and a month with no row. Use a separate test workspace or an isolated database for an insufficient-history scenario. The scheduler can add a current-day snapshot. |

## Local fixture workflow

1. Start the Platform API with a persistent local `DEV_PGDATA` and verify the BFF uses the intended workspace and reader key.
2. Use the Platform API tenant admin to create and run **fixture-mode** sources. GitHub provides code observations, TLS provides endpoints, AWS KMS provides cloud keys, and Certificates supplies certificate observations. Use each connector’s config and credential schema from the Platform API. This path populates source, run, observation, asset, link and evaluation rows through the existing pipeline.
3. For precise UI edge cases use hand-authored SQL in a disposable local workspace. Use workspace-qualified table names and an explicit transaction. Create referenced application/source and policy rows first, then assets, runs, algorithm uses, links, raw observations and findings as needed. Leave shared catalogs and authentication data as created by normal bootstrap. Policy evaluation can change synthetic finding state, so verify responses before asserting exact counts.
4. Add historical rows directly when needed. A manual Platform API snapshot records today’s actual state. It cannot generate prior months. The example below adds two synthetic historical points without overwriting existing snapshots.
5. Check the Platform API responses first, then `/api/overview` in the signed-in UI. A field in the upstream response can still be absent from the current BFF projection.

```sql
BEGIN;
INSERT INTO "default".readiness_snapshots (
    taken_on, application_id, assessed_assets, weak, vulnerable, review, hybrid, resistant,
    severity_critical, severity_high, severity_medium, severity_low, hndl_assets, readiness
)
SELECT month_start::date, NULL, 10, 0, exposed, 0, 0, 10 - exposed,
       0, exposed, 0, 10 - exposed, 0, (10 - exposed) * 10
FROM (VALUES
    (date_trunc('month', now() AT TIME ZONE 'UTC') - interval '2 months', 8),
    (date_trunc('month', now() AT TIME ZONE 'UTC') - interval '1 month', 5)
) AS fixture(month_start, exposed)
ON CONFLICT DO NOTHING;
COMMIT;
```

With those dates initially unused, the monthly series contains 80% then 50% exposure and 20% then 50% readiness. If another snapshot exists later in either month, the monthly endpoint selects that later row. Use `interval=day` to verify the two inserted dates independently.

## Source locations

In the sibling `CipherCtrl-Plane` repo, see `services/platform-api/app/routes_reports.py`, `routes_inventory.py`, `routes_links.py`, `routes_history.py`, `history.py`, `routes_risk.py`, `risk.py`, `routes_sources.py`, `routes_data.py`, `security.py`, `workspace.py`, and `db.py`. Table definitions and constraints are in `services/platform-api/migrations/shared/versions/` and `services/platform-api/migrations/tenant/versions/`. The UI-side entry points are [the Overview handler](../apps/bff/src/overview.ts) and [the platform read models](../apps/bff/src/platform-read-models.ts).
