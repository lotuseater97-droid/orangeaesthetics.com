# Local synthetic review only. Run from the repository root on Windows.
param([switch]$IncludeStaffRoles,[switch]$IncludeMemberRoles)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
$cert = $null
$trusted = $false
$containerStarted = $false
$container = 'oa-owner-review-' + $PID
$temp = Join-Path ([System.IO.Path]::GetTempPath()) ('oa-review-' + [guid]::NewGuid().ToString('N'))
try {
    if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Install Node.js 22 or newer first.' }
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw 'Install and start Docker Desktop first.' }
    $nodeMajor = [int](& node -p "process.versions.node.split('.')[0]")
    if ($nodeMajor -lt 22) { throw 'Node.js 22 or newer is required.' }
    & docker info --format '{{.ServerVersion}}' | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Start Docker Desktop first.' }
    Write-Host 'This starts an isolated local test database, not your Neon database. All review records are discarded when stopped.'
    & npm.cmd ci --prefix app --ignore-scripts --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed.' }
    & docker run --rm -d --name $container -p 127.0.0.1:55432:5432 -e POSTGRES_USER=oa_fixture_admin -e POSTGRES_PASSWORD=oa_fixture_ci_only_not_a_secret -e POSTGRES_DB=oa_fixture_control postgres:16 | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Could not start dedicated PostgreSQL on port 55432. Do not reuse another database.' }
    $containerStarted = $true
    $ready = $false
    for ($n=0; $n -lt 60; $n++) {
        & docker exec $container pg_isready -U oa_fixture_admin -d oa_fixture_control *> $null
        if ($LASTEXITCODE -eq 0) { $ready = $true; break }
        Start-Sleep -Seconds 1
    }
    if (-not $ready) { throw 'Local PostgreSQL did not become ready.' }
    New-Item -ItemType Directory -Path $temp | Out-Null
    $cert = New-SelfSignedCertificate -DnsName 'localhost' -CertStoreLocation 'Cert:\CurrentUser\My' -FriendlyName ('Orange Aesthetics temporary local review ' + $PID) -KeyExportPolicy Exportable -NotAfter (Get-Date).AddHours(12)
    $pfxPass = & node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64url'))"
    $pfxSecure = ConvertTo-SecureString $pfxPass -AsPlainText -Force
    $pfx = Join-Path $temp 'localhost.pfx'
    $cer = Join-Path $temp 'localhost.cer'
    Export-PfxCertificate -Cert $cert -FilePath $pfx -Password $pfxSecure | Out-Null
    Export-Certificate -Cert $cert -FilePath $cer | Out-Null
    Write-Host 'The browser needs to trust the temporary localhost-only certificate. It is removed when this script exits.'
    if ((Read-Host 'Trust this newly generated certificate for this session? Type YES') -cne 'YES') { throw 'Local certificate trust declined. No review server started.' }
    Import-Certificate -FilePath $cer -CertStoreLocation 'Cert:\CurrentUser\Root' | Out-Null
    $trusted = $true
    $env:OA_OWNER_REVIEW = '1'
    $env:OA_DISPOSABLE_POSTGRES = '1'
    $env:OA_REVIEW_TLS_PFX = $pfx
    $env:OA_REVIEW_TLS_PASSPHRASE = $pfxPass
    $roles = @('owner')
    if ($IncludeStaffRoles) { $roles += @('manager','clinician','ma','receptionist') }
    if ($IncludeMemberRoles) { $roles += @('member','member2') }
    foreach ($role in $roles) {
        $secret = Read-Host ("Create a new temporary review password for " + $role + " (16+ characters; not your actual password)") -AsSecureString
        $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
        try { $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr); if ($plain.Length -lt 16 -or $plain.Length -gt 128) { throw 'Password must contain 16 to 128 characters.' }; [Environment]::SetEnvironmentVariable(('OA_REVIEW_PASSWORD_' + $role.ToUpperInvariant()),$plain,'Process') }
        finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr); $plain = $null; $secret.Dispose() }
    }
    $pfxPass = $null
    Write-Host 'Open https://localhost:8790/login after the server prints that it is ready. All selected accounts use this same entrance.'
    Write-Host ('Temporary usernames: ' + ($roles -join ', ') + '. Use the distinct passwords you just created.')
    & node app/server/owner-review-local.mjs
    if ($LASTEXITCODE -ne 0) { throw 'Review launcher exited with an error.' }
}
finally {
    foreach ($key in @('OA_OWNER_REVIEW','OA_DISPOSABLE_POSTGRES','OA_REVIEW_TLS_PFX','OA_REVIEW_TLS_PASSPHRASE','OA_REVIEW_PASSWORD_OWNER','OA_REVIEW_PASSWORD_MANAGER','OA_REVIEW_PASSWORD_CLINICIAN','OA_REVIEW_PASSWORD_MA','OA_REVIEW_PASSWORD_RECEPTIONIST','OA_REVIEW_PASSWORD_MEMBER','OA_REVIEW_PASSWORD_MEMBER2')) { Remove-Item -LiteralPath ('Env:\' + $key) -ErrorAction SilentlyContinue }
    if ($cert) {
        if ($trusted) { Remove-Item -LiteralPath ('Cert:\CurrentUser\Root\' + $cert.Thumbprint) -ErrorAction SilentlyContinue }
        Remove-Item -LiteralPath ('Cert:\CurrentUser\My\' + $cert.Thumbprint) -ErrorAction SilentlyContinue
    }
    if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue }
    if ($containerStarted) { & docker stop $container | Out-Null }
}
