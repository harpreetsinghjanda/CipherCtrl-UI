# Run the frontend, BFF, and Platform API locally

This guide runs the UI and copied BFF from this repository and connects the BFF to the Platform API in `G:\Cipherctrl\Harpreet\CipherCtrl-Plane\services\platform-api`. Browser sign-in uses the existing Cognito pilot. The BFF keeps login transactions and user sessions in DynamoDB. For Platform API data, the BFF retrieves a reader key from Secrets Manager and sends it to the API in a server-side `Authorization: Bearer` header; the key and Cognito tokens are never sent to the browser.

The Cognito pilot values below are currently hard-coded in `apps/bff/src/cognito-smoke.ts`. This local setup uses that existing pool, client, and callback. It is not a generic setup for an arbitrary Cognito pool.

## 1. Prerequisites

- Node.js 22.13+ (or Node 24) and npm, from this repository's `package.json`.
- Python and the Platform API repository's local development dependencies, unless its API is already running on port 8000.
- An AWS profile in the same AWS account and `eu-west-1` region as the Cognito pilot's session table and API key secret. The identity needs DynamoDB access to the auth table and `secretsmanager:GetSecretValue` for the one API key secret. Do not use the deployment profile unless it has these runtime permissions.
- Access to the existing Cognito pilot app client secret. Do not commit it, paste it into chat, or put it in a command that will be saved in shell history.

Use the project root for the remaining frontend/BFF commands:

```powershell
Set-Location 'G:\Cipherctrl\project'
npm ci
```

## 2. Start the Platform API

If the API already runs at `http://localhost:8000`, keep it running and go to step 3. Check that it responds:

```powershell
Invoke-WebRequest 'http://localhost:8000/v1/openapi.json' -UseBasicParsing | Select-Object StatusCode
```

Otherwise, use the Platform API's Docker-free development stack from its repository root. This avoids Docker and provides the API's local development database and supporting processes:

```powershell
Set-Location 'G:\Cipherctrl\Harpreet\CipherCtrl-Plane'
python -m pip install -r services/platform-api/requirements.txt -r services/platform-api/requirements-local.txt
```

Before starting it for the first time, set a private bootstrap administrator password in that terminal. Use a password manager to generate the value; this account is for the API's local admin and is separate from Cognito:

```powershell
$env:BOOTSTRAP_ADMIN_PASSWORD = Read-Host 'Local Platform API admin password'
python scripts/dev_stack.py
```

The development stack serves the API at `http://127.0.0.1:8000`. Keep this terminal open. Its local workspace is `default`; if using an existing API, use the workspace slug configured on that API instead. Follow the Platform API README if its local stack setup changes.

## 3. Check that the API accepts bearer workspace keys

The BFF live client uses the bearer-key security scheme. Confirm the API currently running on port 8000 advertises it:

```powershell
$doc = Invoke-RestMethod 'http://localhost:8000/v1/openapi.json'
$path = '/v1/workspaces/{workspace}/reports/overview'
$doc.paths.PSObject.Properties[$path].Value.get.security | ConvertTo-Json -Compress
```

The result should include `WorkspaceApiKey` (and may also include `APIKeyCookie`). If it only lists `APIKeyCookie`, restart the API from a revision that includes bearer-key auth and the `WorkspaceApiKey` OpenAPI scheme before continuing. A UI login can work while API data calls still fail if this is missing.

## 4. Prepare the existing Cognito pilot and BFF DynamoDB table

In AWS Console, switch to the Cognito pilot's AWS account and `eu-west-1`:

1. In Cognito, find the existing pilot user pool and app client used by this project. The callback URL registered on that client must include `http://localhost:4200/api/auth/callback`; its sign-out URL must include `http://localhost:4200/login`. The app client must allow the authorization code grant and `openid` scope. The project already has a fixed client ID, domain, and issuer for this pilot. Do not create a new pool for this procedure.
2. Record the Cognito user's `sub` value. The local BFF admits only subjects listed in `BFF_COGNITO_PILOT_SUBJECTS`.
3. Find the existing auth table name from the deployed stack's `AuthTableName` output (CloudFormation → stack → Outputs). It must be in `eu-west-1`, have a string partition key named `pk`, and TTL enabled on `ttl`. If no table exists, deploy the pilot stack first to create Cognito/session infrastructure, then use its outputs. The local BFF does not create the table.
4. Retrieve the app client's raw client secret using your approved credential store/console workflow. This is separate from the Platform API key below.

The AWS identity used locally needs the DynamoDB permissions exercised by the BFF session/login stores on this table (read, write, update, and delete items), and `secretsmanager:GetSecretValue` on the Platform API key secret. Set the profile name to one that exists on your machine; this profile is not created by this guide.

## 5. Create a reader key for the Platform API

Use the Platform API's own admin session to create the key. It is separate from Cognito login:

1. Open `http://localhost:8000/v1/docs` and sign in with the local Platform API admin account. For an existing API, use its admin credentials.
2. In the workspace you want the UI to read, call `POST /v1/workspaces/{workspace}/api-keys` with a unique name, role `reader`, and `expires_in_days: 90`. For the Docker-free development stack, the workspace is `default`.
3. Copy the full `cck_<workspace>.<secret>` value when returned. It is displayed once. It must not be a cookie key, JSON object, or `cck_` prefix by itself.
4. In AWS Secrets Manager, create a secret in `eu-west-1` with that exact key as the raw SecretString (no JSON wrapping). Record its name or ARN. Never put this value in frontend environment variables or source control.

The API key is a service credential for BFF-to-API requests. The browser user signs into Cognito; API access is gated by the BFF session and the BFF's fixed `pilot-workspace` analyst identity. The BFF's configured API workspace is independent: set it to the exact workspace embedded in the API key.

## 6. Start the Cognito BFF

Open a new PowerShell terminal in the project root. Set values for this process only. `AWS_PROFILE` must name an existing profile, and `BFF_COGNITO_PILOT_SUBJECTS` must be the Cognito user's `sub` from step 4:

```powershell
Set-Location 'G:\Cipherctrl\project'
$env:NODE_ENV = 'development'
$env:AWS_PROFILE = Read-Host 'Existing AWS CLI profile with DynamoDB and Secrets Manager read access'
$env:AWS_REGION = 'eu-west-1'
$env:BFF_AUTH_REGION = 'eu-west-1'
$env:BFF_AUTH_TABLE = Read-Host 'CloudFormation AuthTableName output'
$env:BFF_COGNITO_CLIENT_SECRET = Read-Host 'Existing Cognito app client secret'
$env:BFF_COGNITO_PILOT = '1'
$env:BFF_COGNITO_PILOT_SUBJECTS = Read-Host 'Allowed Cognito sub value(s), comma separated'
$env:BFF_PORT = '3000'
$env:BFF_PLATFORM_API_MODE = 'live'
$env:BFF_PLATFORM_API_ORIGIN = 'http://localhost:8000'
$env:BFF_PLATFORM_API_WORKSPACE = Read-Host 'Platform API workspace slug embedded in reader key'
$env:BFF_PLATFORM_API_KEY_SECRET_ID = Read-Host 'Secrets Manager name or ARN containing raw reader key'
npm run bff:fixture
```

Despite the script name, `BFF_COGNITO_PILOT=1` enables Cognito with DynamoDB sessions; do **not** set `BFF_FIXTURE_SESSION=1`. Keep this terminal running. A successful startup means configuration was parsed; it does not prove credentials or API access until the requests below succeed. Default BFF session idle expiry is 15 minutes, absolute expiry 60 minutes (also bounded by the Cognito token expiry). Login transactions expire after 5 minutes. These values can be overridden with the `BFF_SESSION_IDLE_MINUTES` and `BFF_SESSION_ABSOLUTE_MINUTES` environment variables.

## 7. Start the frontend

Open another PowerShell terminal:

```powershell
Set-Location 'G:\Cipherctrl\project'
$env:BFF_ORIGIN = 'http://127.0.0.1:3000'
npm run dev -- --port 4200
```

Visit `http://localhost:4200`. The browser talks to same-origin `/api/*` routes in Next.js, which proxy to the BFF on port 3000. Use the exact `localhost` hostname because it is registered as the Cognito callback and the session cookie is host-bound.

## 8. Verify login, session, and API access

1. Open `http://localhost:4200/api/session`. Before login it should return `401` (unauthenticated), not a BFF connectivity error.
2. Open `http://localhost:4200/login`, sign in through the existing Cognito hosted UI, and allow the callback to return to the application.
3. Check `http://localhost:4200/api/session`. It should return the analyst session fields, including workspace and expiry. The browser should hold an HttpOnly `__Host-cc_session` cookie; it must not receive the Cognito access token or API key.
4. Check the browser network panel for `GET /api/overview`. It should return `200` with API-backed Overview data. The BFF sends the API reader key in the bearer header after validating its Cognito session.
5. In AWS CloudWatch, inspect the API response/request logs if the session works but Overview fails. Do not log or share client secrets, API key values, access tokens, session cookies, or CSRF tokens.
6. Use the UI's sign-out action. The BFF invalidates the DynamoDB session after CSRF validation and redirects through Cognito logout. A subsequent `/api/session` should return `401`.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| `Session unavailable` before login | Confirm all three services are running, frontend URL is `localhost:4200`, BFF is on 3000, and the frontend terminal has `BFF_ORIGIN=http://127.0.0.1:3000`. Check BFF startup logs and its `BFF_COGNITO_PILOT=1` setting. |
| Cognito callback error | Confirm callback/sign-out URLs, app client ID/secret, region/pool issuer, authorization code grant, and `openid` scope. Use `localhost`, not `127.0.0.1`, in the browser. |
| Cognito login succeeds but session is unavailable | Confirm the callback `sub` is in `BFF_COGNITO_PILOT_SUBJECTS`; confirm table name, `pk` key, `ttl`, region/account, and local AWS DynamoDB permissions. |
| Login is rejected after callback | This pilot only admits explicitly allowlisted Cognito subject IDs. Verify the exact `sub`, with no spaces other than separators in a comma-separated list. |
| Session works, Overview returns unavailable | Confirm API schema includes `WorkspaceApiKey`; API origin is reachable from the BFF; API workspace matches the key's `cck_<workspace>.` prefix; Secrets Manager contains the raw key; profile/region and `GetSecretValue` permission are correct; key is active, unexpired, and role is `reader`. |
| AWS profile not found | Run `aws configure list-profiles`, set `AWS_PROFILE` to one of the listed names, and check `aws sts get-caller-identity --profile <profile>`. The BFF does not use a profile called `my-aws-profile` unless you created that profile. |
| API says unauthorized for key creation | Use the Platform API's own admin session in `/v1/docs`. Cognito browser login does not grant API admin rights. |

## Local limitations

- This uses hard-coded existing Cognito pilot settings and the BFF's pilot analyst identity mapping; it is for local integration verification, not a general tenant identity implementation.
- The BFF only routes the mapped resources to live API endpoints. Inventory, Reports, and other unmapped routes may still show pilot/mock behavior. Live API mode currently covers Overview, Discovery runs, Graph, and Integrations sources.
- A local `http://localhost:8000` API origin is allowed only for a development BFF on loopback. AWS Lambda requires an HTTPS Platform API origin reachable from AWS.
- `BFF_COGNITO_CLIENT_SECRET` and AWS credentials remain in the BFF process environment/profile. Clear the shell variable when done (`Remove-Item Env:BFF_COGNITO_CLIENT_SECRET`) and close the terminal. Do not save these values in `.env`, frontend config, or source control.
