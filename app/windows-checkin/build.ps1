param([string]$Output = (Join-Path $PSScriptRoot 'out'))
$ErrorActionPreference = 'Stop'
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $csc)) { throw '.NET Framework C# compiler required.' }
New-Item -ItemType Directory -Force -Path $Output | Out-Null
$refs = @('/nologo','/optimize+','/warn:4','/langversion:5','/r:System.dll','/r:System.Core.dll','/r:System.Management.dll','/r:System.Security.dll','/r:System.Web.Extensions.dll','/r:System.Windows.Forms.dll','/r:System.Drawing.dll')
$core = Join-Path $PSScriptRoot 'CheckinCore.cs'
& $csc @refs /target:winexe /main:OrangeCheckin.Program "/out:$Output\OrangeAestheticsCheckIn.exe" $core (Join-Path $PSScriptRoot 'Program.cs')
if ($LASTEXITCODE -ne 0) { throw 'Windows tray build failed.' }
& $csc @refs /target:exe /main:OrangeCheckin.SelfTests "/out:$Output\SelfTests.exe" $core (Join-Path $PSScriptRoot 'SelfTests.cs')
if ($LASTEXITCODE -ne 0) { throw 'Windows self-test build failed.' }
& (Join-Path $Output 'SelfTests.exe')
if ($LASTEXITCODE -ne 0) { throw 'Windows self-tests failed.' }
Remove-Item -LiteralPath (Join-Path $Output 'SelfTests.exe')
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'README.md') -Destination $Output
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'startup.ps1') -Destination $Output
Get-FileHash -Algorithm SHA256 (Join-Path $Output 'OrangeAestheticsCheckIn.exe') | Format-List
