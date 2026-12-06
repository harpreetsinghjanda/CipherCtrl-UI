# CipherCtrl Next.js port

The existing Next.js App Router, React, Base UI, Tailwind and theme provider render the read-only Analyst app. The copied Fastify BFF lives in `apps/bff`. The Next.js Node route handler forwards browser `/api/*` requests to it, preserving the browser host, cookies, query strings, redirects and attachment bodies. The fixture and Cognito pilot use the same browser routes.

## Runtime map

| Route | Implementation | BFF resources |
| --- | --- | --- |
| `/`, `/login`, all protected routes | App shell, header, responsive sidebar and session gate | Session, navigation access, feature flags, sign-in and sign-out |
| `/overview` | KPI cards and accessible breakdowns | Overview |
| `/cryptobom`, `/cryptobom/:assetId` | Persistent inventory layout, filters, paging and asset sheet | Asset list and detail |
| `/discovery`, `/discovery/:tab` | Connected sources, correlated asset tables and scan history | Discovery asset tabs and runs |
| `/graph` | Interactive bipartite graph and relationship list | Graph |
| `/risk` | Ordered asset scores and reported factors | Risk |
| `/reports` | JSON and CSV downloads | Reports |
| `/integrations` | Connector catalogue and configured sources | Integration sources |

## Local fixture

Use Node 22.13+ or Node 24. Run `npm ci` in this workspace. These ports leave any existing Cognito pilot or Angular frontend running.

In a clean Bash session at the UI repository root:

```bash
export NODE_ENV='development'
export BFF_FIXTURE_SESSION='1'
export BFF_FIXTURE_ORIGIN='http://localhost:4300'
export BFF_PORT='4301'
for section in OVERVIEW DISCOVERY CRYPTOBOM GRAPH REPORTS RISK INTEGRATIONS; do
  export "BFF_FLAG_NAV_$section=true"
done
for feature in OVERVIEW_DEMO DISCOVERY_ASSETS GRAPH RISK; do
  export "BFF_FIXTURE_$feature=1"
done
npm run bff:fixture
```

In a separate terminal:

```bash
export BFF_ORIGIN='http://127.0.0.1:4301'
npx --no-install next dev --port 4300
```

Open [CipherCtrl fixture](http://localhost:4300) and choose **Sign in**. The browser URL must match `BFF_FIXTURE_ORIGIN` exactly. If Next.js prints a different port, check whether the app is already running at `http://localhost:4300`. Using another port or `127.0.0.1` with this fixture configuration returns 403 and shows “Session unavailable.” For the registered local Cognito pilot, use the copied BFF with the existing pilot environment in a separate terminal. The default frontend origin is `http://localhost:4200`, and the proxy target defaults to `http://127.0.0.1:3000`.

## Local Cognito pilot with live Overview

For the complete end-to-end instructions, including starting the Platform API, preparing Cognito/DynamoDB, creating a reader key, starting the BFF and frontend, and validating the flow, follow the [local full-stack guide](local-full-stack.md). The brief notes below describe the current behavior and limitations.

Start the Platform API at `http://localhost:8000/` before running this verification. The local Cognito BFF can call Overview, Discovery runs, Graph, and Integrations sources. This path requires the Cognito pilot session and a manually provisioned API `reader` key; fixture-only sign-in cannot call the API.

In a separate Bash session, configure the existing Cognito pilot environment (`BFF_COGNITO_CLIENT_SECRET`, `BFF_COGNITO_PILOT_SUBJECTS`, `BFF_AUTH_TABLE`, and AWS credentials/profile), then add:

```bash
export NODE_ENV='development'
export BFF_COGNITO_PILOT='1'
export BFF_PLATFORM_API_MODE='live'
export BFF_PLATFORM_API_ORIGIN='http://localhost:8000'
IFS= read -r -p 'Platform API workspace slug: ' BFF_PLATFORM_API_WORKSPACE
export BFF_PLATFORM_API_WORKSPACE
IFS= read -r -p 'Secrets Manager ARN containing the raw workspace reader key: ' BFF_PLATFORM_API_KEY_SECRET_ID
export BFF_PLATFORM_API_KEY_SECRET_ID
npm run bff:fixture
```

The AWS SDK uses the configured local AWS credentials to read that secret. The key must be stored as the raw `cck_<workspace>.<secret>` string, and its embedded workspace must match `BFF_PLATFORM_API_WORKSPACE`. In the frontend terminal, use the Cognito pilot frontend/proxy settings for the BFF port (normally 3000); do not set `BFF_FIXTURE_SESSION=1` for this path. Only the local development BFF may use plain HTTP, and only for loopback hosts. AWS Lambda still requires an HTTPS API origin.

Before starting live mode, obtain the API workspace slug and Secrets Manager ARN. If the running API advertises cookie-only security for workspace reads, restart it from a revision that advertises `WorkspaceApiKey`. In live mode, Inventory, Risk, both reports, and the Code, Network, and Cloud & KMS Discovery tabs use the Platform API. IAM and Infrastructure remain unavailable.

The API source accepts `Authorization: Bearer cck_<workspace>.<secret>` on workspace operations that do not require the admin role. If the API is running in Docker, first make sure `/Users/harpreet/development/cipherctrl/CipherCtrl-Plane/.env` is present, then rebuild the API from the Platform repository root:

```bash
cd "/Users/harpreet/development/cipherctrl/CipherCtrl-Plane"
docker compose -f compose.yaml -f compose.dev.yaml up -d --no-deps --build platform-api
```

Use `curl` and `jq` to confirm the live schema advertises the cookie and bearer alternatives before turning on BFF live mode:

```bash
curl -fsS http://localhost:8000/v1/openapi.json |
  jq -c '.paths["/v1/workspaces/{workspace}/reports/overview"].get.security'
```

The output should contain both `APIKeyCookie` and `WorkspaceApiKey`. Admin API-key management remains session-cookie-only.

## Verification commands

```bash
npm run lint
npm run typecheck
npm run build
npm run bff:test
export CIPHERCTRL_ORIGIN='http://localhost:4300'
npx playwright install chromium
unset CIPHERCTRL_E2E_CHANNEL
export CIPHERCTRL_SCREENSHOTS='docs/frontend-port-evidence'
npm run test:e2e
```

To use an installed Microsoft Edge browser, set `CIPHERCTRL_E2E_CHANNEL=msedge` for the test run. Screenshots are optional and the browser suite expects the expanded fixture with all seven section flags enabled.

## Contract observations

The redacted expanded fixture asset probe returned 63 assets with `demo: true`. The inspected row contained ID, name, type, state, application, algorithms, environment, last seen and quantum. The projection supplied Type, State and Application filter options. The expanded inventory preview enables quantum filtering. The Overview link uses the explicit capability flag.

CryptoBOM source and risk cells remain blank. Placeholder views have their own columns and empty states. Discovery's correlated asset projections populate the name and application columns. The connected-source cards show unavailable connection status. The original fixture OpenAPI snapshot is available at `apps/bff/test/contracts/baseline.openapi.json`.

Live Cognito/DynamoDB, real upstream data and the hosted AWS pilot remain outside local fixture verification.


## Local results

Lint passed for the port, route entry points, the copied BFF and the browser regression. Frontend type checking, the production frontend build and the BFF build passed. All 68 BFF tests passed. SHA-256 comparison found identical contents for all 61 copied BFF files.

Browser verification used Microsoft Edge against the production Next.js build on port 4300 and the expanded fixture on port 4301. The suite covers fixture sign-in and sign-out, signed-in reload, access and expiry handling, inventory search and pagination, routed sheet keyboard behavior, each delivered section, both export filenames, desktop and mobile layouts, and both themes.

- Overview [desktop light](frontend-port-evidence/overview-light-desktop.png), [desktop dark](frontend-port-evidence/overview-dark-desktop.png), [mobile light](frontend-port-evidence/overview-light-mobile.png), [mobile dark](frontend-port-evidence/overview-dark-mobile.png)
- Discovery [desktop light](frontend-port-evidence/discovery-light-desktop.png), [mobile dark](frontend-port-evidence/discovery-dark-mobile.png)
- CryptoBOM [desktop light](frontend-port-evidence/inventory-light-desktop.png), [mobile dark](frontend-port-evidence/inventory-dark-mobile.png)
- Asset sheet [desktop light](frontend-port-evidence/asset-sheet-light-desktop.png), [mobile dark](frontend-port-evidence/asset-sheet-dark-mobile.png)
- Crypto Graph [desktop light](frontend-port-evidence/graph-light-desktop.png), [mobile dark](frontend-port-evidence/graph-dark-mobile.png)

The Docker-free AWS build and deployment are documented in the [AWS pilot deployment guide](aws-pilot-deployment.md).

If a local Next.js upgrade from the earlier deployment design reports `MODULE_UNPARSABLE` for `app/api/[...path]/route.ts`, stop the local Next.js process, rename the generated `.next/dev` folder, and run the local startup command again. Next.js will regenerate the development cache for the renamed local proxy route.
