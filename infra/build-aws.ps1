[CmdletBinding()]
param([switch]$BffOnly)

$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
    $packageFiles = @('infra/bff-package/package.json', 'infra/bff-package/package-lock.json')
    if (Select-String -LiteralPath $packageFiles -Pattern '"(?:file:|link:|workspace:)|"link"\s*:\s*true' -Quiet) {
        throw 'The BFF Lambda package must use registry dependencies. Remove local package links before building.'
    }
    if (-not $BffOnly) {
        $previousMode = $env:NEXT_PUBLIC_STATIC_EXPORT
        try {
            $env:NEXT_PUBLIC_STATIC_EXPORT = '1'
            & npm.cmd run build
            if ($LASTEXITCODE -ne 0) { throw 'Static frontend build failed.' }
            if (-not (Test-Path -LiteralPath 'dist/site/cryptobom.html')) { throw 'Static frontend output is incomplete.' }
        }
        finally {
            $env:NEXT_PUBLIC_STATIC_EXPORT = $previousMode
        }
    }

    & npm.cmd exec -- tsc -p apps/bff/tsconfig.fixture.json
    if ($LASTEXITCODE -ne 0) { throw 'Hosted BFF compilation failed.' }

    $artifact = New-Item -Path 'dist/deploy/pilot-bff' -ItemType Directory -Force
    foreach ($folder in 'fixture', 'src', 'test') {
        Copy-Item -Path "dist/apps/bff-fixture/$folder" -Destination $artifact.FullName -Recurse -Force
    }
    Copy-Item -LiteralPath $packageFiles -Destination $artifact.FullName -Force

    $template = 'infra/hosted-pilot.template.yaml'
    if ($BffOnly) {
        & sam build --template-file $template --build-dir .aws-sam/bff-build
    } else {
        & sam build --template-file $template
    }
    if ($LASTEXITCODE -ne 0) { throw 'SAM build failed.' }
}
finally {
    Pop-Location
}

