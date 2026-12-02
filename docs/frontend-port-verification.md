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

In a clean PowerShell terminal:

```powershell
$env:NODE_ENV = 'development'
$env:BFF_FIXTURE_SESSION = '1'
$env:BFF_FIXTURE_ORIGIN = 'http://localhost:4300'
$env:BFF_PORT = '4301'
foreach ($section in 'OVERVIEW','DISCOVERY','CRYPTOBOM','GRAPH','REPORTS','RISK','INTEGRATIONS') {
  [Environment]::SetEnvironmentVariable("BFF_FLAG_NAV_$section", 'true', 'Process')
}
foreach ($switch in 'OVERVIEW_DEMO','DISCOVERY_ASSETS','GRAPH','RISK') {
  [Environment]::SetEnvironmentVariable("BFF_FIXTURE_$switch", '1', 'Process')
}
npm run bff:fixture
```

In a separate terminal:

```powershell
$env:BFF_ORIGIN = 'http://127.0.0.1:4301'
npm run dev -- --port 4300
```

Open [CipherCtrl fixture](http://localhost:4300) and choose **Sign in**. The browser URL must match `BFF_FIXTURE_ORIGIN` exactly. If Next.js prints a different port, check whether the app is already running at `http://localhost:4300`. Using another port or `127.0.0.1` with this fixture configuration returns 403 and shows “Session unavailable.” For the registered local Cognito pilot, use the copied BFF with the existing pilot environment in a separate terminal. The default frontend origin is `http://localhost:4200`, and the proxy target defaults to `http://127.0.0.1:3000`.

## Local Cognito pilot with live Overview

For the complete end-to-end instructions, including starting the Platform API, preparing Cognito/DynamoDB, creating a reader key, starting the BFF and frontend, and validating the flow, follow the [local full-stack guide](local-full-stack.md). The brief notes below describe the current behavior and limitations.

The platform API at `http://localhost:8000/` is reachable from this development environment. The local Cognito BFF can call Overview, Discovery runs, Graph, and Integrations sources. This path requires the Cognito pilot session and a manually provisioned API `reader` key; fixture-only sign-in cannot call the API.

In a separate PowerShell terminal, configure the existing Cognito pilot environment (`BFF_COGNITO_CLIENT_SECRET`, `BFF_COGNITO_PILOT_SUBJECTS`, `BFF_AUTH_TABLE`, and AWS credentials/profile), then add:

```powershell
$env:NODE_ENV = 'development'
$env:BFF_COGNITO_PILOT = '1'
$env:BFF_PLATFORM_API_MODE = 'live'
$env:BFF_PLATFORM_API_ORIGIN = 'http://localhost:8000'
$env:BFF_PLATFORM_API_WORKSPACE = Read-Host 'Platform API workspace slug'
$env:BFF_PLATFORM_API_KEY_SECRET_ID = Read-Host 'Secrets Manager ARN containing the raw workspace reader key'
npm run bff:fixture
```

The AWS SDK uses the configured local AWS credentials to read that secret. The key must be stored as the raw `cck_<workspace>.<secret>` string, and its embedded workspace must match `BFF_PLATFORM_API_WORKSPACE`. In the frontend terminal, use the Cognito pilot frontend/proxy settings for the BFF port (normally 3000); do not set `BFF_FIXTURE_SESSION=1` for this path. Only the local development BFF may use plain HTTP, and only for loopback hosts. AWS Lambda still requires an HTTPS API origin.

The API workspace slug and Secrets Manager ARN were not included with the API URL; obtain those before starting live mode. The OpenAPI document currently served at `http://localhost:8000/v1/openapi.json` lists cookie-only security for workspace reads, while the BFF requires the documented workspace bearer key. Restart/update the API to the version that advertises `WorkspaceApiKey` before attempting live reads. In live mode, unmapped Discovery tabs return unavailable; Inventory and Reports remain on their existing pilot behavior.

The API source accepts `Authorization: Bearer cck_<workspace>.<secret>` on workspace operations that do not require the admin role. If the API is running in Docker, first make sure `G:\Cipherctrl\Harpreet\CipherCtrl-Plane\.env` is present, then rebuild the API from the Platform repository root:

```powershell
Set-Location 'G:\Cipherctrl\Harpreet\CipherCtrl-Plane'
docker compose -f compose.yaml -f compose.dev.yaml up -d --no-deps --build platform-api
```

Confirm the live schema advertises the cookie and bearer alternatives before turning on BFF live mode:

```powershell
$doc = Invoke-RestMethod 'http://localhost:8000/v1/openapi.json'
$path = '/v1/workspaces/{workspace}/reports/overview'
$doc.paths.PSObject.Properties[$path].Value.get.security | ConvertTo-Json -Compress
```

The output should contain both `APIKeyCookie` and `WorkspaceApiKey`. Admin API-key management remains session-cookie-only. The local Docker rebuild could not be completed from this environment because the Platform repository `.env` is missing.

## Verification commands

```powershell
npm run lint
npm run typecheck
npm run build
npm run bff:test
$env:CIPHERCTRL_ORIGIN = 'http://localhost:4300'
$env:CIPHERCTRL_E2E_CHANNEL = 'msedge'
$env:CIPHERCTRL_SCREENSHOTS = 'docs/frontend-port-evidence'
npm run test:e2e
```

Use the installed Edge browser as shown or install Playwright Chromium with `npx playwright install chromium` and omit the channel variable. Screenshots are optional and the browser suite expects the expanded fixture with all seven section flags enabled.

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
