# Run the frontend, BFF, and Platform API locally

To populate a local workspace with synthetic data for UI checks, follow the [UI data seeding guide](local-ui-data-seeding.md).

This guide runs the UI and copied BFF from this repository and connects the BFF to the Platform API in `/Users/harpreet/development/cipherctrl/CipherCtrl-Plane/services/platform-api`. Browser sign-in uses the existing Cognito pilot. The BFF keeps login transactions and user sessions in DynamoDB. For Platform API data, the BFF retrieves a reader key from Secrets Manager and sends it to the API in a server-side `Authorization: Bearer` header; the key and Cognito tokens are never sent to the browser.

The local BFF defaults to the original Cognito pilot pool. To use another pool, set its hosted domain, app client ID, and issuer together in step 6. The local callback is always `http://localhost:4200/api/auth/callback`.

## 1. Prerequisites

- Node.js 22.13+ (or Node 24) and npm, from this repository's `package.json`.
- Python 3.12 and the Platform API repository's local development dependencies, unless its API is already running on port 8000.
- `curl` and `jq` for the Platform API checks.
- An AWS profile in the same AWS account and `eu-west-1` region as the Cognito pilot's session table and API key secret. The identity needs DynamoDB access to the auth table and `secretsmanager:GetSecretValue` for the one API key secret. Do not use the deployment profile unless it has these runtime permissions.
- Access to the existing Cognito pilot app client secret. Do not commit it, paste it into chat, or put it in a command that will be saved in shell history.

In macOS Terminal, start Bash and install dependencies from the UI repository root:

```bash
bash
cd "/Users/harpreet/development/cipherctrl/CipherCtrl-UI"
npm ci
```

## 2. Start the Platform API

If the API already runs at `http://localhost:8000`, keep it running and go to step 3. Check that it responds:

```bash
curl -fsS -o /dev/null -w '%{http_code}\n' http://localhost:8000/v1/openapi.json
```

Otherwise, use the Platform API's Docker-free development stack from its repository root. This avoids Docker and provides the API's local development database and supporting processes:

```bash
cd "/Users/harpreet/development/cipherctrl/CipherCtrl-Plane"
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r services/platform-api/requirements.txt -r services/platform-api/requirements-local.txt
```

Before starting it for the first time, set a private bootstrap administrator password in that terminal. Use a password manager to generate the value; this account is for the API's local admin and is separate from Cognito:

```bash
IFS= read -rs -p 'Local Platform API admin password: ' BOOTSTRAP_ADMIN_PASSWORD
printf '\n'
export BOOTSTRAP_ADMIN_PASSWORD
python scripts/dev_stack.py
```

The development stack serves the API at `http://127.0.0.1:8000`. Keep this terminal open. Its local workspace is `default`; if using an existing API, use the workspace slug configured on that API instead. Follow the Platform API README if its local stack setup changes.

## 3. Check that the API accepts bearer workspace keys

The BFF live client uses the bearer-key security scheme. Confirm the API currently running on port 8000 advertises it:

```bash
curl -fsS http://localhost:8000/v1/openapi.json |
  jq -c '.paths["/v1/workspaces/{workspace}/reports/overview"].get.security'
```

The result should include `WorkspaceApiKey` (and may also include `APIKeyCookie`). If it only lists `APIKeyCookie`, restart the API from a revision that includes bearer-key auth and the `WorkspaceApiKey` OpenAPI scheme before continuing. A UI login can work while API data calls still fail if this is missing.

## 4. Prepare the existing Cognito pilot and BFF DynamoDB table

In AWS Console, switch to the Cognito pilot's AWS account and `eu-west-1`:

1. In Cognito, find the user pool containing your sign-in account and its app client. The callback URL registered on that client must include `http://localhost:4200/api/auth/callback`; its sign-out URL must include `http://localhost:4200/login`. The app client must have a secret and allow the authorization code grant, the `openid` scope, and sign-in with the Cognito user pool.
2. Add each authorized user to the `CipherCtrlAnalysts` group in the selected pool.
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

Open a new Bash session in the project root. If you use pool `eu-west-1_F6ZhzT3iW`, set these values in that terminal before running the startup block:

```bash
export BFF_COGNITO_DOMAIN='https://cipherctrl-user.auth.eu-west-1.amazoncognito.com'
export BFF_COGNITO_CLIENT_ID='78ar0bpktpn2u3ofkisf7t7k3h'
export BFF_COGNITO_ISSUER='https://cognito-idp.eu-west-1.amazonaws.com/eu-west-1_F6ZhzT3iW'
```

For another pool, substitute its domain, app client ID, and issuer. For the original pilot pool, leave all three variables unset. Use the client secret for the selected app client. `AWS_PROFILE` must name an existing profile.

```bash
cd "/Users/harpreet/development/cipherctrl/CipherCtrl-UI"
export NODE_ENV='development'
IFS= read -r -p 'Existing AWS CLI profile with DynamoDB and Secrets Manager read access: ' AWS_PROFILE
export AWS_PROFILE
export AWS_REGION='eu-west-1'
export BFF_AUTH_REGION='eu-west-1'
IFS= read -r -p 'CloudFormation AuthTableName output: ' BFF_AUTH_TABLE
export BFF_AUTH_TABLE
IFS= read -rs -p 'Existing Cognito app client secret: ' BFF_COGNITO_CLIENT_SECRET
printf '\n'
export BFF_COGNITO_CLIENT_SECRET
export BFF_COGNITO_PILOT='1'
export BFF_PORT='3000'
export BFF_PLATFORM_API_MODE='live'
export BFF_PLATFORM_API_ORIGIN='http://localhost:8000'
IFS= read -r -p 'Platform API workspace slug embedded in reader key: ' BFF_PLATFORM_API_WORKSPACE
export BFF_PLATFORM_API_WORKSPACE
IFS= read -r -p 'Secrets Manager name or ARN containing raw reader key: ' BFF_PLATFORM_API_KEY_SECRET_ID
export BFF_PLATFORM_API_KEY_SECRET_ID
npm run bff:fixture
```

Despite the script name, `BFF_COGNITO_PILOT=1` enables Cognito with DynamoDB sessions; do **not** set `BFF_FIXTURE_SESSION=1`. Keep this terminal running. A successful startup means configuration was parsed; it does not prove credentials or API access until the requests below succeed. Default BFF session idle expiry is 15 minutes, absolute expiry 60 minutes (also bounded by the Cognito token expiry). Login transactions expire after 5 minutes. These values can be overridden with the `BFF_SESSION_IDLE_MINUTES` and `BFF_SESSION_ABSOLUTE_MINUTES` environment variables.

The BFF requires membership in `CipherCtrlAnalysts`. Existing allowlist sessions require a fresh sign-in. Group membership is verified from the signed access token at sign-in. Membership removal takes effect for new sessions. An existing session can last until its configured expiry.

## 7. Start the frontend

Open another Bash session:

```bash
cd "/Users/harpreet/development/cipherctrl/CipherCtrl-UI"
export BFF_ORIGIN='http://127.0.0.1:3000'
npm run dev -- --hostname 127.0.0.1
```

Visit `http://localhost:4200`. The browser talks to same-origin `/api/*` routes in Next.js, which proxy to the BFF on port 3000. Use the exact `localhost` hostname because it is registered as the Cognito callback and the session cookie is host-bound.

## 8. Verify login, session, and API access

1. Open `http://localhost:4200/api/session`. Before login it should return `401` (unauthenticated), not a BFF connectivity error.
2. Open `http://localhost:4200/login`, sign in through the existing Cognito hosted UI, and allow the callback to return to the application.
3. Check `http://localhost:4200/api/session`. It should return the analyst session fields, including workspace and expiry. The local browser should hold a host-only, HttpOnly `cc_local_session` cookie. Cognito tokens and the API key stay on the server.
4. Check the browser network panel for `GET /api/overview`. It should return `200` with API-backed Overview data. The BFF sends the API reader key in the bearer header after validating its Cognito session.
5. In AWS CloudWatch, inspect the API response/request logs if the session works but Overview fails. Do not log or share client secrets, API key values, access tokens, session cookies, or CSRF tokens.
6. Use the UI's sign-out action. The BFF invalidates the DynamoDB session after CSRF validation and redirects through Cognito logout. A subsequent `/api/session` should return `401`.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| `Session unavailable` before login | Confirm all three services are running, frontend URL is `localhost:4200`, BFF is on 3000, and the frontend terminal has `BFF_ORIGIN=http://127.0.0.1:3000`. Check BFF startup logs and its `BFF_COGNITO_PILOT=1` setting. |
| Cognito rejects the password on its sign-in page | Check that the browser's Cognito domain and `client_id` belong to the pool containing your sign-in account. Restart the BFF after updating its environment variables and start a fresh sign-in at `http://localhost:4200/login`. |
| `/api/auth/start` returns `503 SERVICE_UNAVAILABLE` | Check the BFF log entry `Cognito login start failed` for `errorName`. This step stores a temporary PKCE transaction in DynamoDB before redirecting to Cognito. Confirm `BFF_AUTH_TABLE`, `BFF_AUTH_REGION`, AWS profile/account, table `pk` key, and `dynamodb:PutItem` permission. A local configuration error can also fail before the write. |
| Cognito callback error | Confirm callback/sign-out URLs, app client ID/secret, region/pool issuer, authorization code grant, and `openid` scope. Use `localhost`, not `127.0.0.1`, in the browser. |
| Cognito login succeeds but session is unavailable | Confirm the user is in the configured Cognito group and has completed a fresh sign-in; confirm table name, `pk` key, `ttl`, region/account, and local AWS DynamoDB permissions. |
| Login is rejected after callback | Verify the user belongs to `CipherCtrlAnalysts` in the pool configured in step 6. |
| Session works, Overview returns unavailable | Confirm API schema includes `WorkspaceApiKey`; API origin is reachable from the BFF; API workspace matches the key's `cck_<workspace>.` prefix; Secrets Manager contains the raw key; profile/region and `GetSecretValue` permission are correct; key is active, unexpired, and role is `reader`. |
| Risk page is empty, `/api/risk` returns `400`, or `/api/risk/applications` returns `404` | Restart the BFF using `npm run bff:fixture` after pulling changes; that command recompiles the BFF before starting it. Confirm the browser requests `/api/risk?limit=10&offset=0` and `/api/risk/applications?limit=10&offset=0`. For the hosted pilot, redeploy the API Gateway route for `/api/risk/applications` to `AnalysisFunction` as well. |
| AWS profile not found | Run `aws configure list-profiles`, set `AWS_PROFILE` to one of the listed names, and check `aws sts get-caller-identity --profile <profile>`. The BFF does not use a profile called `my-aws-profile` unless you created that profile. |
| API says unauthorized for key creation | Use the Platform API's own admin session in `/v1/docs`. Cognito browser login does not grant API admin rights. |

For a callback that returns `401 AUTHENTICATION_REQUIRED`, look for `Cognito callback rejected` with that correlation ID in the BFF terminal. For `missing_browser_binding` or `invalid_or_expired_transaction`, start a fresh sign-in at `http://localhost:4200/login` in the same browser and finish within five minutes. For `token_exchange`, check the configured app client's raw secret. For `token_validation`, check the issuer and client ID. For `group_not_allowed`, confirm the exact group membership in Cognito.

## Local limitations

- This setup uses the BFF's pilot analyst identity mapping for local integration verification.
- Live mode covers Overview, Discovery runs, Code, Network, Cloud & KMS, IAM and Infrastructure observations, Inventory, Risk, both report downloads, Graph, and Integrations sources. IAM and Infrastructure show rows when matching observations exist in the workspace.
- A local `http://localhost:8000` API origin is allowed only for a development BFF on loopback. AWS Lambda requires an HTTPS Platform API origin reachable from AWS.
- `BFF_COGNITO_CLIENT_SECRET` and AWS credentials remain in the BFF process environment/profile. Clear the shell variable when done (`unset BFF_COGNITO_CLIENT_SECRET`) and close the terminal. Do not save these values in `.env`, frontend config, or source control.
