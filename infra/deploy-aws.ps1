[CmdletBinding()]
param(
    [string]$StackName = 'cipherctrl-next-pilot',
    [string]$Region = 'eu-west-1',
    [string]$Profile,
    [string]$CognitoDomainPrefix,
    [switch]$ReuseOriginalCognito,
    [string]$ExistingCognitoClientSecretId,
    [string]$ExistingAuthTableName,
    [string[]]$AnalystSubject,
    [ValidateSet('mock', 'live')][string]$PlatformApiMode,
    [string]$PlatformApiOrigin,
    [string]$PlatformApiWorkspace,
    [string]$PlatformApiKeySecretArn
)

$ErrorActionPreference = 'Stop'
$awsOptions = @('--region', $Region)
if ($Profile) { $awsOptions += @('--profile', $Profile) }

$modeCount = 0
if (-not [string]::IsNullOrWhiteSpace($CognitoDomainPrefix)) { $modeCount++ }
if ($ReuseOriginalCognito.IsPresent) { $modeCount++ }
if (-not [string]::IsNullOrWhiteSpace($ExistingCognitoClientSecretId)) { $modeCount++ }
if ($modeCount -ne 1) {
    throw 'Specify exactly one of -CognitoDomainPrefix, -ReuseOriginalCognito, or -ExistingCognitoClientSecretId.'
}
if (($ReuseOriginalCognito -or $ExistingCognitoClientSecretId) -and $Region -ne 'eu-west-1') {
    throw 'The original Cognito pilot requires eu-west-1.'
}

Push-Location (Join-Path $PSScriptRoot '..')
try {
    $template = '.aws-sam/build/template.yaml'
    if (-not (Test-Path -LiteralPath $template)) {
        throw 'Run infra/build-aws.ps1 before deploying.'
    }
    if (-not (Select-String -LiteralPath $template -Pattern '^  SiteBucketName:' -Quiet) -or
        -not (Test-Path -LiteralPath 'dist/site/index.html' -PathType Leaf) -or
        -not (Test-Path -LiteralPath 'dist/site/_next/static' -PathType Container)) {
        throw 'The static frontend build is missing. Run npm run build:aws before deploying.'
    }
    foreach ($functionName in @('PilotBff', 'AuthFunction', 'OverviewFunction', 'DiscoveryFunction', 'InventoryFunction', 'AnalysisFunction', 'IntegrationsFunction')) {
        if (Test-Path -LiteralPath ".aws-sam/build/$functionName/node_modules/my-project") {
            throw "The $functionName artifact contains a link to the workspace from an older build. Run npm run build:aws before deploying."
        }
    }

    $parameters = @()
    $platformModeExplicit = $PSBoundParameters.ContainsKey('PlatformApiMode')
    $currentStackParameters = @()
    if (-not $platformModeExplicit -or
        ($PlatformApiMode -eq 'live' -and (-not $PlatformApiOrigin -or -not $PlatformApiWorkspace -or -not $PlatformApiKeySecretArn))) {
        $currentJson = & aws cloudformation describe-stacks @awsOptions --stack-name $StackName --query 'Stacks[0].Parameters' --output json 2>$null
        if ($LASTEXITCODE -eq 0 -and $currentJson) {
            $currentStackParameters = @((($currentJson -join [Environment]::NewLine) | ConvertFrom-Json))
        }
    }
    if (-not $platformModeExplicit) {
        $currentMode = ($currentStackParameters | Where-Object ParameterKey -eq 'PlatformApiMode' | Select-Object -First 1).ParameterValue
        $PlatformApiMode = if ($currentMode -in @('mock', 'live')) { $currentMode } else { 'mock' }
    }
    $parameters += "PlatformApiMode=$PlatformApiMode"
    if ($PlatformApiMode -eq 'live') {
        foreach ($setting in @('PlatformApiOrigin', 'PlatformApiWorkspace', 'PlatformApiKeySecretArn')) {
            if (-not (Get-Variable -Name $setting -ValueOnly)) {
                $previous = ($currentStackParameters | Where-Object ParameterKey -eq $setting | Select-Object -First 1).ParameterValue
                if ($previous) { Set-Variable -Name $setting -Value $previous }
            }
        }
    }
    if ($PlatformApiMode -eq 'live') {
        if ([string]::IsNullOrWhiteSpace($PlatformApiOrigin) -or
            [string]::IsNullOrWhiteSpace($PlatformApiWorkspace) -or
            [string]::IsNullOrWhiteSpace($PlatformApiKeySecretArn)) {
            throw 'Live platform API mode requires -PlatformApiOrigin, -PlatformApiWorkspace, and -PlatformApiKeySecretArn.'
        }
        $apiUri = $null
        if (-not [Uri]::TryCreate($PlatformApiOrigin, [UriKind]::Absolute, [ref]$apiUri) -or
            $apiUri.Scheme -ne 'https' -or $apiUri.AbsolutePath -ne '/' -or $apiUri.Query -or $apiUri.Fragment -or
            $apiUri.GetLeftPart([UriPartial]::Authority) -ne $PlatformApiOrigin) {
            throw '-PlatformApiOrigin must be a canonical HTTPS origin without a path, query, or fragment.'
        }
        if ($PlatformApiKeySecretArn -notmatch '^arn:[A-Za-z0-9-]+:secretsmanager:[A-Za-z0-9-]+:[0-9]{12}:secret:[A-Za-z0-9/_+=.@!-]+$') {
            throw '-PlatformApiKeySecretArn must be the complete Secrets Manager ARN.'
        }
        $parameters += @(
            "PlatformApiOrigin=$PlatformApiOrigin",
            "PlatformApiWorkspace=$PlatformApiWorkspace",
            "PlatformApiKeySecretArn=$PlatformApiKeySecretArn"
        )
    }
    if ($CognitoDomainPrefix) { $parameters += "CognitoDomainPrefix=$CognitoDomainPrefix" }
    if ($ExistingAuthTableName) { $parameters += "ExistingAuthTableName=$ExistingAuthTableName" }
    if ($AnalystSubject.Count -gt 0) {
        $subjects = @($AnalystSubject | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() })
        $subjectPattern = '^[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$'
        if (@($subjects | Where-Object { $_ -notmatch $subjectPattern }).Count -gt 0 -or
            @($subjects | Select-Object -Unique).Count -ne $subjects.Count) {
            throw 'AnalystSubject must contain unique Cognito sub UUIDs. Supply multiple subjects as an array or comma-separated values.'
        }
        $origin = & aws cloudformation describe-stacks @awsOptions --stack-name $StackName --query "Stacks[0].Outputs[?OutputKey=='PilotUrl'].OutputValue | [0]" --output text
        if ($LASTEXITCODE -ne 0 -or $origin -notmatch '^https://[a-z0-9]+\.cloudfront\.net$') {
            throw 'Deploy the bootstrap pass first and check the stack PilotUrl output.'
        }
        $parameters += @("PilotOrigin=$origin", "CognitoPilotSubject=$($subjects -join ',')")
    }

    if ($ReuseOriginalCognito) {
        $secretArgs = @($Region, $StackName)
        if ($Profile) { $secretArgs += $Profile }
        $ExistingCognitoClientSecretId = & node infra/ensure-original-cognito-secret.mjs @secretArgs
        if ($LASTEXITCODE -ne 0 -or $ExistingCognitoClientSecretId -notmatch '^arn:aws:secretsmanager:eu-west-1:[0-9]{12}:secret:[A-Za-z0-9/_+=.@!-]+$') {
            throw 'The original Cognito secret could not be prepared.'
        }
    }
    if ($ExistingCognitoClientSecretId) { $parameters += "ExistingCognitoClientSecretId=$ExistingCognitoClientSecretId" }

    & sam deploy --template-file $template --stack-name $StackName @awsOptions --resolve-s3 --capabilities CAPABILITY_IAM --confirm-changeset --no-fail-on-empty-changeset --parameter-overrides @parameters
    if ($LASTEXITCODE -ne 0) { throw 'SAM deployment failed.' }

    $outputsJson = & aws cloudformation describe-stacks @awsOptions --stack-name $StackName --query 'Stacks[0].Outputs' --output json
    if ($LASTEXITCODE -ne 0) { throw 'Could not read the static site deployment outputs.' }
    $outputs = ($outputsJson -join [Environment]::NewLine) | ConvertFrom-Json
    $bucket = ($outputs | Where-Object OutputKey -eq 'SiteBucketName').OutputValue
    $distribution = ($outputs | Where-Object OutputKey -eq 'DistributionId').OutputValue
    if (-not $bucket -or -not $distribution) { throw 'The stack did not return the site bucket and distribution.' }

    & aws s3 sync 'dist/site/_next/static' "s3://$bucket/_next/static" @awsOptions --cache-control 'public,max-age=31536000,immutable' --only-show-errors
    if ($LASTEXITCODE -ne 0) { throw 'Static frontend asset upload failed.' }
    & aws s3 sync 'dist/site' "s3://$bucket" @awsOptions --exclude '_next/static/*' --cache-control 'no-cache' --only-show-errors
    if ($LASTEXITCODE -ne 0) { throw 'Static frontend page upload failed.' }
    & aws cloudfront create-invalidation --distribution-id $distribution --paths '/*' @awsOptions --query 'Invalidation.Id' --output text
    if ($LASTEXITCODE -ne 0) { throw 'Static frontend was uploaded but CloudFront invalidation failed.' }
}
finally {
    Pop-Location
}

