# Seed a local workspace for UI testing

This guide loads synthetic records into the PostgreSQL workspace behind the Platform API. The live BFF reads that API through the existing workspace reader key. The seed includes applications, Code observations, TLS endpoints, KMS keys, certificates, asset links, findings, scan history, source status, correlations, historical readiness, graph context, teams, directory entries, and notifications. It uses example names under `.test` and does not start connector jobs.

## 1. Start the Platform API with persistent PostgreSQL

If your local Platform API is already running with persistent `DEV_PGDATA`, keep it running and use that data directory in step 2. Otherwise start a dedicated local stack from the `CipherCtrl-Plane` root. Use your existing virtual environment and bootstrap settings from the [local full-stack guide](local-full-stack.md).

```bash
cd /Users/harpreet/development/cipherctrl/CipherCtrl-Plane
source .venv/bin/activate
export DEV_PGDATA="$PWD/config/ui-fixture-pgdata"
export BOOTSTRAP_TENANT='default'
python scripts/dev_stack.py
```

Leave this terminal open. Wait for the API on port 8000 and the local connector registrations. The seed expects the GitHub, TLS, KMS, Certificates, and ServiceNow manifests. The default local startup starts these connectors. Keep the same data directory across restarts. A new directory creates a separate database, workspace and reader-key store.

## 2. Validate and load the fixture

Run the following in a second terminal from the UI repository. The loader needs the directory containing the running server’s Unix socket. Use `lsof -nP -U | rg '\.s\.PGSQL\.5432'` to find the full socket path, then omit the final `/.s.PGSQL.5432` when setting `PG_SOCKET_DIR`. For the existing local stack the directory is `config/pgdata`. Use `config/ui-fixture-pgdata` only if you started the separate fixture stack in step 1.

```bash
cd /Users/harpreet/development/cipherctrl/CipherCtrl-UI
PLANE_DIR="$PWD/../CipherCtrl-Plane"
PG_SOCKET_DIR="$PLANE_DIR/config/pgdata"
WORKSPACE_SLUG='default'

"$PLANE_DIR/.venv/bin/python" scripts/seed-platform-ui.py \
  --socket-dir "$PG_SOCKET_DIR" --workspace "$WORKSPACE_SLUG" --check

"$PLANE_DIR/.venv/bin/python" scripts/seed-platform-ui.py \
  --socket-dir "$PG_SOCKET_DIR" --workspace "$WORKSPACE_SLUG"
```

The check rolls back fixture rows. PostgreSQL sequence numbers may still advance. The second command commits the rows in a single transaction. Find the synthetic records using the `[UI Seed]` prefix. Rerunning the seed skips its existing IDs and does not refresh their timestamps or overwrite existing monthly snapshot dates. Use a fresh fixture database to reset relative dates or get exact fixture-only totals. Avoid shared or production databases.

## 3. Confirm the Platform API returns the fixtures

Open `http://localhost:8000/v1/docs`. Sign in with the local Platform API account for the seeded workspace, or authorize with its reader key. Expand these GET operations under `/v1/workspaces/{workspace}` and set `workspace` to the slug used above.

| Platform API request | What to look for |
| --- | --- |
| `/reports/overview` | Positive inventory and HNDL counts, algorithm buckets, and six fixture certificates expiring within 90 days or already expired. The certificate preview is limited to five. |
| `/observations?surface=Code` | Two observations for the same Payments repository, with distinct observation IDs and locations. |
| `/endpoints` and `/keys?type=kms_key` | Payments TLS endpoint and its linked certificate, plus the Archive KMS key. |
| `/runs` and `/sources` | Completed, partial, and failed runs, a context run, and a Code source that has never run. |
| `/certificates` and `/cbom` | Certificate examples with expired, today, soon, outside-window and unknown expiry. CycloneDX output with seeded assets. |
| `/risk/applications` and `/risk/assets` | Ranked synthetic applications and assets. The Unassessed application has no score. |
| `/findings/summary`, `/findings`, and `/findings/{finding_id}` | Open, resolved and excepted examples. For the ticket and validation note, look up the Static RSA key exchange finding and use the returned ID in the detail request. |
| `/history/readiness?days=365&interval=month` and `/correlations` | Historical points with numeric and null readiness and a group awaiting review. Existing later snapshots in the same month can affect monthly selection. |
| `/graph`, `/applications`, and `/keys?type=key_pair` | Payments endpoint → certificate → key pair, repository → KMS key, and a CMDB host. The Platform API graph exposes relationships beyond the current BFF’s asset-to-algorithm graph. |
| `/notifications` and `/teams` | Critical finding, failed run, and expiring certificate notifications, plus two synthetic teams. |
| `/users` | Two disabled synthetic directory entries. Use a Platform API admin session for this request. The fixture accounts cannot sign in. |

Totals can include pre-existing workspace data. Scheduled policy evaluation and correlation recomputation can change live derived records after seeding. Use an isolated test database when asserting exact counts, and check the API immediately before a screenshot or rendering test.

## 4. Connect the BFF and check the UI

1. Set `BFF_PLATFORM_API_MODE=live`, `BFF_PLATFORM_API_ORIGIN=http://127.0.0.1:8000`, and `BFF_PLATFORM_API_WORKSPACE` to the seeded slug. Keep the existing raw workspace reader key in Secrets Manager if you reused the same database. For a fresh database, create a reader key in the Platform API for that workspace and store the complete key as plaintext in a local-test secret. Set `BFF_PLATFORM_API_KEY_SECRET_ID` to the correct secret.
2. Restart the BFF with `npm run bff:fixture` using the rest of the [local setup](local-full-stack.md). Open the frontend on port 4200 and sign in as a member of `CipherCtrlAnalysts`.
3. Open Overview, Scan History, Integrations, and Reports. Verify Overview counts, the synthetic runs and configured sources, and the CBOM download. In the network panel check `/api/overview`, `/api/discovery/runs`, `/api/integrations/sources`, and `/api/reports/cbom`. Inspect the visible values and downloaded file. Check the asset-based routes using the public IDs returned by the API.
4. Use the Platform API responses for readiness trends, correlation review, detailed source status, application-risk exports, and remediation exports until those fields and screens are wired. Database rows cannot enable UI capabilities that have no live projection. See the [parity spec](../spec/SPEC-mock-parity.md) and [fixture map](../spec/SPEC-overview-database-fixtures.md).

### Sections without live screens or data contracts

The Platform API can already return seeded Remediation detail, notifications, teams, and users. Those responses can support implementation and API checks while their analyst UI routes are unavailable. Settings such as retention and preferences keep the workspace defaults.

[UI-only mock data](../scripts/fixtures/ui-only-mock-data.json) covers the Migration Planner and the IAM and Infrastructure Discovery tables. Use it in isolated component tests or a labelled mock UI. These datasets have no supported Platform API contract and the SQL loader does not import them. Help has no database fixture.

### Readable ID compatibility

The Platform API revision in this workspace exposes readable IDs such as `AST-1001` and `FIND-1001`. Use IDs returned by the API in detail requests. PostgreSQL UUIDs in the fixture are internal keys.

The BFF also accepts those public asset references where asset UUIDs were accepted by earlier versions. Revision 0021 serves inventory observations and algorithm groups instead of the legacy asset list. The UI labels those totals by row type and opens asset details using the resource ID from each observation.

If the API returns 401 after you switch PostgreSQL directories, first check whether the reader key was created in the new database. If the seed reports missing connector manifests, start the expected local connectors and wait for them to register before rerunning step 2.

## Seed IAM, Infrastructure and KMS on revision 0021

For the imported `default.sql` stack, use the separate [Discovery surface loader](../scripts/seed-discovery-surfaces.py). It targets revision `0021` and inserts two tenant-scoped sample observations per surface. IAM fixtures use synthetic crypto settings, Infrastructure fixtures use synthetic library records, and Cloud fixtures use synthetic KMS keys. The sources are disabled and the loader does not start scans.

From the UI repository, while the API is running:

```bash
PLANE_DIR="$PWD/../CipherCtrl-Plane"
PG_SOCKET_DIR="$PLANE_DIR/config/import-pgdata"

"$PLANE_DIR/.venv/bin/python" scripts/seed-discovery-surfaces.py \
  --socket-dir "$PG_SOCKET_DIR" --workspace default --check

"$PLANE_DIR/.venv/bin/python" scripts/seed-discovery-surfaces.py \
  --socket-dir "$PG_SOCKET_DIR" --workspace default
```

The first command validates and rolls back fixture rows. The second commits them. Reruns keep the same fixture IDs. Use `GET /v1/workspaces/default/observations` with `surface=IAM` or `surface=Infrastructure` in the Platform API docs to verify them. Identify synthetic rows by the `[UI Seed]` prefix or `evidence.ui_fixture`.

These generic observation records are available through the Platform API. After restarting the BFF, open the IAM and Infrastructure tabs in Discovery Center. The BFF maps the seeded fields from the API and leaves fields unavailable when the observation has no matching value.

To seed only KMS keys, add `--surface Cloud` to the loader command. Verify them with `GET /v1/workspaces/default/keys?type=kms_key` and reload the Cloud & KMS tab.
