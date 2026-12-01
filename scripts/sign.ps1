<#
  Code-signs one file. Tauri calls this for every executable and installer it builds
  (bundle.windows.signCommand), passing the file path.

  Two ways to sign, both configured only through GitHub Secrets (never committed):

  A) Azure Trusted Signing (recommended: no certificate file to protect)
       AZURE_TENANT_ID, AZURE_CLIENT_ID, AZURE_CLIENT_SECRET
       TRUSTED_SIGNING_ENDPOINT   e.g. https://weu.codesigning.azure.net
       TRUSTED_SIGNING_ACCOUNT    the Trusted Signing account name
       TRUSTED_SIGNING_PROFILE    the certificate profile name
     Needs `trusted-signing-cli` on PATH (the release workflow installs it).

  B) A code-signing certificate (.pfx)
       WINDOWS_CERTIFICATE           the .pfx file, base64-encoded
       WINDOWS_CERTIFICATE_PASSWORD  its password
     Uses signtool.exe from the Windows SDK.

  With neither configured (for example a local build), the file is left unsigned and a
  warning is printed: the build still succeeds.
#>
param([Parameter(Mandatory = $true)][string]$File)
$ErrorActionPreference = "Stop"
$timestamp = "http://timestamp.digicert.com"

if ($env:TRUSTED_SIGNING_ACCOUNT) {
  Write-Host "Signing with Azure Trusted Signing: $File"
  & trusted-signing-cli -e $env:TRUSTED_SIGNING_ENDPOINT -a $env:TRUSTED_SIGNING_ACCOUNT -c $env:TRUSTED_SIGNING_PROFILE -d "Viduli" $File
  if ($LASTEXITCODE -ne 0) { throw "trusted-signing-cli failed with exit code $LASTEXITCODE" }
  exit 0
}

if ($env:WINDOWS_CERTIFICATE) {
  $pfx = Join-Path $env:RUNNER_TEMP "viduli-signing.pfx"
  try {
    [IO.File]::WriteAllBytes($pfx, [Convert]::FromBase64String($env:WINDOWS_CERTIFICATE))
    $signtool = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\*\x64\signtool.exe" | Sort-Object FullName -Descending | Select-Object -First 1
    if (-not $signtool) { throw "signtool.exe not found (install the Windows SDK)." }
    Write-Host "Signing with certificate: $File"
    & $signtool.FullName sign /f $pfx /p $env:WINDOWS_CERTIFICATE_PASSWORD /fd sha256 /tr $timestamp /td sha256 /d "Viduli" $File
    if ($LASTEXITCODE -ne 0) { throw "signtool failed with exit code $LASTEXITCODE" }
  } finally {
    Remove-Item $pfx -ErrorAction SilentlyContinue
  }
  exit 0
}

Write-Warning "No signing secrets configured: leaving $File unsigned. Windows SmartScreen will warn when it is run."
exit 0
