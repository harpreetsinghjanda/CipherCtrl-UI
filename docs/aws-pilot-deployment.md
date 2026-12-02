# Build and deploy the CipherCtrl AWS pilot

This workspace contains the Next.js frontend, copied Fastify BFF, and SAM infrastructure. CloudFront serves the static Next.js export from a private S3 bucket and routes same-origin `/api/*` to API Gateway and the BFF Lambda. CloudFront origin access control grants the distribution read access to the site bucket. The BFF uses Cognito for sign-in and DynamoDB for one-time login transactions and sessions. It admits only Cognito subjects in the configured allowlist. Data remains synthetic by default; Overview, Discovery runs, Graph, and Integrations can be explicitly configured to use the platform API.

## Deployment and request flow

```mermaid
flowchart TB
  subgraph build[Build and deploy from Windows]
    Dev[Developer workstation]
    Build[npm run build:aws<br/>Static Next.js export + BFF Lambda ZIP]
    Deploy[infra/deploy-aws.ps1<br/>SAM deploy + site upload]
    CFN[AWS CloudFormation]
    Artifact[SAM managed artifact bucket]
    Dev --> Build --> Deploy --> CFN
    Build --> Artifact
    Artifact --> CFN
  end

  subgraph aws[AWS pilot resources]
    CF[CloudFront distribution<br/>HTTPS entry point]
    Route[CloudFront Function<br/>rewrites browser routes to HTML files]
    Site[(Private S3 site bucket<br/>Next.js HTML, JS, CSS, assets)]
    OAC[Origin Access Control<br/>signed S3 reads]
    API[API Gateway HTTP API<br/>/api/{proxy+}]
    AuthLambda[Auth/session Lambda<br/>Fastify + Cognito]
    OverviewLambda[Overview Lambda<br/>Fastify]
    DiscoveryLambda[Discovery Lambda<br/>Fastify]
    InventoryLambda[Inventory/reports Lambda<br/>Fastify]
    AnalysisLambda[Graph/risk Lambda<br/>Fastify]
    IntegrationsLambda[Integrations Lambda<br/>Fastify]
    Table[(DynamoDB auth table<br/>login transactions + sessions)]
    Secrets[(Secrets Manager<br/>Cognito client secret<br/>CloudFront origin secret)]
    ApiKeySecret[(Secrets Manager<br/>Platform API workspace key)]
    PlatformApi[CipherCtrl-Plane Platform API]
    Pool[Cognito User Pool<br/>new or existing]
    Allow[Configured Cognito sub allowlist]
  end

  CFN -. provisions .-> CF
  CFN -. provisions .-> Site
  CFN -. provisions .-> API
  CFN -. provisions .-> AuthLambda
  CFN -. provisions .-> OverviewLambda
  CFN -. provisions .-> DiscoveryLambda
  CFN -. provisions .-> InventoryLambda
  CFN -. provisions .-> AnalysisLambda
  CFN -. provisions .-> IntegrationsLambda
  CFN -. provisions .-> Table
  CFN -. provisions .-> Secrets
  CFN -. optionally provisions .-> Pool
  Deploy -- uploads static site --> Site
  CF --> Route
  Route -->|page and asset paths| Site
  Site -. private read permission .-> OAC
  OAC -. grants CF access .-> CF
  CF -->|/api/* with origin header| API
  API -->|auth, session, access| AuthLambda
  API -->|/api/overview| OverviewLambda
  API -->|/api/discovery/*| DiscoveryLambda
  API -->|/api/assets/* and /api/reports/*| InventoryLambda
  API -->|/api/graph and /api/risk| AnalysisLambda
  API -->|/api/integrations/sources| IntegrationsLambda
  Secrets -. origin secret to every function .-> AuthLambda
  Secrets -. client secret only .-> AuthLambda
  Secrets -. origin secret .-> OverviewLambda
  Secrets -. origin secret .-> DiscoveryLambda
  Secrets -. origin secret .-> InventoryLambda
  Secrets -. origin secret .-> AnalysisLambda
  Secrets -. origin secret .-> IntegrationsLambda
  ApiKeySecret -. read only by configured data Lambdas in live mode .-> OverviewLambda
  ApiKeySecret -. read only by configured data Lambdas in live mode .-> DiscoveryLambda
  ApiKeySecret -. read only by configured data Lambdas in live mode .-> AnalysisLambda
  ApiKeySecret -. read only by configured data Lambdas in live mode .-> IntegrationsLambda
  OverviewLambda -->|Bearer workspace key after BFF session authorization| PlatformApi
  DiscoveryLambda -->|Bearer workspace key after BFF session authorization| PlatformApi
  AnalysisLambda -->|Bearer workspace key after BFF session authorization| PlatformApi
  IntegrationsLambda -->|Bearer workspace key after BFF session authorization| PlatformApi
  AuthLambda -->|creates, reads, refreshes, revokes| Table
  OverviewLambda -->|validates shared session| Table
  DiscoveryLambda -->|validates shared session| Table
  InventoryLambda -->|validates shared session| Table
  AnalysisLambda -->|validates shared session| Table
  IntegrationsLambda -->|validates shared session| Table
  AuthLambda -->|token exchange + signing-key verification| Pool
  AuthLambda -->|allows only configured subs| Allow
  OverviewLambda -->|enforces same sub allowlist| Allow
  DiscoveryLambda -->|enforces same sub allowlist| Allow
  InventoryLambda -->|enforces same sub allowlist| Allow
  AnalysisLambda -->|enforces same sub allowlist| Allow
  IntegrationsLambda -->|enforces same sub allowlist| Allow

  Browser[User browser] -->|HTTPS page request| CF
  Browser -->|sign in / callback redirects| Pool
  Pool -->|authorization code| Browser
  Browser -->|same-origin callback + session cookie| CF
  Browser -->|authenticated API requests + cookie| CF
```

The browser talks to one CloudFront URL. Page and asset requests go to the private S3 bucket; the CloudFront Function maps routes such as `/overview` and `/cryptobom/<id>` to the exported HTML files. `/api/*` bypasses that rewrite and goes through API Gateway, which sends each route group to its domain Lambda. All functions verify the CloudFront origin header and validate the same DynamoDB-backed session and Cognito subject allowlist. Only the Auth/session Lambda receives Cognito client configuration and handles browser sign-in and token validation. DynamoDB stores short-lived login transactions and server-side sessions; the browser receives an HttpOnly session cookie.

The current catch-all `PilotBff` Lambda remains deployed without an API Gateway route as a rollback target. Its function name is included in the stack outputs. The domain Lambda names are also exposed as stack outputs.

| API Gateway route | Lambda |
| --- | --- |
| `GET /api/healthz`, `GET /api/auth/{proxy+}`, `POST /api/auth/logout`, `GET /api/session`, `GET /api/navigation/access`, `GET /api/config/features` | `AuthFunction` |
| `GET /api/overview` | `OverviewFunction` |
| `GET /api/discovery/{proxy+}` | `DiscoveryFunction` |
| `GET /api/assets`, `GET /api/assets/{assetId}`, `GET /api/reports/{proxy+}` | `InventoryFunction` |
| `GET /api/graph`, `GET /api/risk` | `AnalysisFunction` |
| `GET /api/integrations/sources` | `IntegrationsFunction` |

The stack outputs `AuthFunctionName`, `OverviewFunctionName`, `DiscoveryFunctionName`, `InventoryFunctionName`, `AnalysisFunctionName`, `IntegrationsFunctionName`, and `LegacyPilotBffFunctionName` for AWS Console log lookup.

For an existing Cognito client, the deployment script stores its raw client secret in Secrets Manager. For a new Cognito pool, CloudFormation creates the pool and client. Secrets Manager also holds the shared CloudFront-to-BFF origin secret.

## Requirements

**This pilot's current BFF dependency setup is not suitable for production release.** The hosted BFF functions enable Node's `--experimental-require-module` option because the locked Fastify injection dependency loads the ESM-only `cookie` package from CommonJS. AWS disables this Node feature by default and warns that functions using this experimental option are not eligible for the Lambda service-level agreement or AWS Support. The dependency chain must be upgraded and the flag removed before production release. Track this release blocker in the [project backlog](../tasks/backlog.md).

- Node 22, npm, Windows PowerShell 5.1, AWS CLI v2, and AWS SAM CLI.
- An AWS profile with deployment access in the chosen region. SAM publishes the BFF ZIP through its managed S3 bucket. The deploy script also needs permission to upload files to the stack’s frontend bucket and invalidate CloudFront. CloudFormation also needs permission to resolve Secrets Manager references and create the resources and IAM roles in the template.
- For a new Cognito pool, choose an available Cognito domain prefix and an email address for the invited Analyst. To reuse the original Cognito client, select its AWS account and deploy in `eu-west-1`.

## 1. Select and verify your AWS CLI profile

Open Windows PowerShell. Use the same terminal for the steps below so the PowerShell variables stay available.

```powershell
Set-Location 'G:\Cipherctrl\project'
aws --version
sam --version
aws configure list-profiles
```

`my-aws-profile` was example text in the previous guide. If you see a profile for the intended AWS account, enter its exact name when prompted below.

If your organization uses IAM Identity Center and you need a profile, create one with the SSO start URL and SSO region provided by your administrator. Select the deployment account and permission set in the browser. The SSO region can differ from the deployment region. Use a current AWS CLI v2 if your installed version lacks the interactive SSO options. [AWS CLI IAM Identity Center setup](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-sso.html)

```powershell
aws configure sso --profile cipherctrl-deploy
```

If your AWS administrator has already issued access keys for CLI use, you can configure them interactively with `aws configure --profile cipherctrl-deploy`. Enter credentials only at the CLI prompts. [AWS CLI configuration and credentials](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-files.html)

```powershell
$stack = 'cipherctrl-next-pilot'
$region = 'eu-west-1'
$profile = (Read-Host 'Enter an existing profile name, or leave blank to use the current AWS CLI credentials').Trim()
$awsOptions = @('--region', $region)

if ($profile) {
    $availableProfiles = @(aws configure list-profiles)
    if ($LASTEXITCODE -ne 0 -or $profile -notin $availableProfiles) {
        throw 'Profile not found. Run aws configure list-profiles and enter an exact name.'
    }
    $awsOptions += @('--profile', $profile)
}
```

If the selected profile uses IAM Identity Center, sign in with `aws sso login --profile $profile`. Then verify the account and role:

```powershell
aws sts get-caller-identity @awsOptions --query '{Account:Account,Arn:Arn}' --output table
if ($LASTEXITCODE -ne 0) { throw 'AWS login failed. Check your credentials before continuing.' }
```

Compare the account ID and role with the intended deployment account. If you left the profile blank, the CLI uses its current credential resolution, which can include an active `AWS_PROFILE`. The identity check tells you which account and role that resolves to. [AWS CLI caller identity](https://docs.aws.amazon.com/cli/latest/reference/sts/get-caller-identity.html)

## 2. Build the deployment package

Build the static frontend and BFF ZIP from the workspace:

```powershell
npm ci
npm run build:aws
```

A successful build produces the frontend files in `dist/site` and the SAM deployment template at `.aws-sam/build/template.yaml`. Both artifacts build without Docker. Use `npm run build:aws -- -BffOnly` to build the BFF separately for local checks.

If SAM reports a missing file under `PilotBff/node_modules/my-project/bff-build`, rebuild with `npm run build:aws` before retrying deployment. The old BFF artifact contains a workspace junction. The corrected package uses registry dependencies exclusively.

## 3. Choose Cognito and DynamoDB settings

```powershell
$deployment = @{ StackName = $stack; Region = $region }
if ($profile) { $deployment.Profile = $profile }
```

**Create a new Cognito pool.** Enter a unique, available domain prefix:

```powershell
$deployment.CognitoDomainPrefix = Read-Host 'New Cognito domain prefix'
```

**Or reuse the original Cognito pilot.** Keep `eu-west-1` and let the deployment script prepare the secret:

```powershell
$deployment.ReuseOriginalCognito = $true
```

On the first run, the script retrieves the original app client's secret from Cognito and stores it as a raw string at `cipherctrl/<stack-name>/original-cognito-client` in Secrets Manager. Later runs reuse the entry, and SAM receives its ARN. The deployment identity needs permission to describe the Cognito app client and to describe, create, and tag the secret. CloudFormation needs permission to read its value. The secret is created before the SAM change set and persists independently of the stack. [Secrets Manager CreateSecret](https://docs.aws.amazon.com/secretsmanager/latest/apireference/API_CreateSecret.html)

If you already manage the client secret yourself, set `$deployment.ExistingCognitoClientSecretId` to its name or ARN instead of setting `ReuseOriginalCognito`.

By default the stack creates a DynamoDB auth table. To reuse an existing table in the same account and region, confirm that its partition key is the string `pk` and TTL is enabled on `ttl`. Then run `$deployment.ExistingAuthTableName = Read-Host 'Existing DynamoDB table name'`.

## 4. Create the stack

```powershell
.\infra\deploy-aws.ps1 @deployment
```

Review the SAM change set before confirming it. If you update a stack that previously ran Next.js on Lambda, the change set switches the existing distribution to S3 and removes the frontend Lambda. The site may be briefly unavailable during the switch. After CloudFormation finishes, the script uploads the site assets and pages and requests a CloudFront invalidation. Wait for the invalidation to finish, then print the stack outputs. Save the `PilotUrl` and, for a new pool, `CognitoUserPoolId`.

For an already active pilot, use the existing stack name, profile, Cognito settings, and Analyst subject allowlist. Skip the bootstrap command above and run the activation command in step 5 to apply the S3 update.

```powershell
aws cloudformation describe-stacks @awsOptions --stack-name $stack --query 'Stacks[0].Outputs[].{Name:OutputKey,Value:OutputValue}' --output table
```

## 5. Activate Cognito sign-in

- **New pool.** Open Amazon Cognito in the deployment region. Select the pool from `CognitoUserPoolId`, open **Users**, create each Analyst account, then open each user and copy their `sub`.
- **Existing pool.** In the existing app client, add `<PilotUrl>/api/auth/callback` to allowed callback URLs and `<PilotUrl>/login` to allowed sign-out URLs. Substitute the exact `PilotUrl` output and keep any URLs still in use. Copy the `sub` for each user you want to admit.

The hosted pilot accepts a comma-separated allowlist of Cognito `sub` UUIDs. Every admitted user currently receives the same read-only Analyst role and synthetic `pilot-workspace` data.

```powershell
$subjects = @(
    (Read-Host 'First Analyst Cognito sub').Trim(),
    (Read-Host 'Second Analyst Cognito sub').Trim()
)
if (@($subjects | Where-Object { -not $_ }).Count -gt 0) { throw 'Enter a Cognito sub for each admitted Analyst.' }
.\infra\deploy-aws.ps1 @deployment -AnalystSubject $subjects
```

Add one `Read-Host` line per user to admit more than two. Review and confirm the change set; the script reads the CloudFront address from the same stack. To change the allowlist later, redeploy with the complete desired list. A user removed from the list cannot sign in again, and their next authenticated BFF request will be denied.

## 6. Test the deployed app

1. Open `PilotUrl` and choose **Sign in**. Cognito should prompt you to sign in. Use the allowlisted Analyst account.
2. Open and reload a CryptoBOM asset detail URL, then download a report.
3. Sign out and confirm Cognito returns you to `/login`. A subsequent request to `/api/session` should return HTTP 401.

If SAM reports a missing profile, rerun `aws configure list-profiles` from that terminal and repeat step 1. If SSO expired between deployment passes, run `aws sso login --profile $profile` again and repeat the identity check. If the identity check succeeds and SAM reports `AccessDenied`, review the failing CloudFormation event or SAM error with the AWS administrator for the verified account.

See the [local fixture setup and verification](frontend-port-verification.md). By default, the hosted UI uses synthetic fixture data.

## Enable the platform API for Overview and Discovery runs

Live mode connects the protected Overview, Discovery runs, Graph, and Integrations sources routes to the Platform API. Other Discovery tabs return unavailable responses. Inventory, Reports, and other unmapped routes retain their existing pilot behavior; they are not Platform API live data.

1. In the platform API, use an administrator session to create a workspace API key with role `reader` and a finite expiry. Create one for the API workspace that should back this deployment. The API returns the full key only once; keep it available for the next step.
2. In AWS Secrets Manager, create a secret in the same AWS region as this stack. Store the complete raw key string (`cck_<workspace>.<secret>`) as the secret value, without JSON wrapping. Record the secret ARN. The BFF checks that the key prefix's workspace matches the configured API workspace.
3. Set the live API deployment values and redeploy. Use the actual HTTPS API origin, workspace slug, and secret ARN:

```powershell
$deployment.PlatformApiMode = 'live'
$deployment.PlatformApiOrigin = Read-Host 'Platform API HTTPS origin (for example https://api.example.com)'
$deployment.PlatformApiWorkspace = Read-Host 'Platform API workspace slug'
$deployment.PlatformApiKeySecretArn = Read-Host 'Secrets Manager ARN containing the raw workspace key'
.\infra\deploy-aws.ps1 @deployment
```

The SAM template grants only `OverviewFunction` and `DiscoveryFunction` permission to read the configured secret. They call `GET /v1/workspaces/{workspace}/reports/overview` and `GET /v1/workspaces/{workspace}/runs` with the key in the `Authorization: Bearer` header, after validating the Cognito-backed BFF session and its allowlist. The key is never sent to the browser. Use `PlatformApiMode='mock'` to switch these routes back to synthetic fixture data. The API origin must be reachable over HTTPS from Lambda; a private API may require VPC networking that this pilot template does not configure.

The deployment script preserves the stack's current API mode when `PlatformApiMode` is omitted. Set `$deployment.PlatformApiMode = 'mock'` explicitly to switch back, and pass `live` plus all three API settings whenever you intentionally enable or update live mode.

The live Overview response currently returns `crypto_assets` and `findings_by_severity`. Discovery runs are paged by the BFF and project only `id`, `status`, `trigger`, `source_name`, `surface`, `started_at`, nullable `finished_at`, and record/quarantine/error counts. Other Overview fields remain unavailable until mapped. Upstream errors, invalid responses, and timeouts fail with safe BFF errors and do not fall back to mock data.

For a planned no-outage key rotation, create a second key with a new name, update the Secrets Manager value, wait at least five minutes for the BFF's bounded key cache to expire, verify Overview and Discovery runs with the new key, then revoke the old key. The API's immediate rotate operation invalidates the old value and is not the no-outage procedure.

## Local verification

The Docker-free build and SAM template validation passed. Four Playwright tests passed against the static export and the fixture BFF using the CloudFront HTML rewrite rules. They cover fixture sign-in and sign-out, navigation, CryptoBOM deep links and reloads, access errors, and session expiry. Live Cognito sign-in and the CloudFront origin switch require a deployed stack.

[AWS CloudFront origin access control for private S3 buckets](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-restricting-access-to-s3.html).
The BFF-only SAM build succeeded. Its packaged handler loaded its bundled dependencies, returned 503 before activation, and rejected a direct request without the origin check with status 403.
