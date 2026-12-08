# Explicit opt-in only; run from a permanent folder with the built exe.
param([Parameter(Mandatory=$true)][ValidateSet('Enable','Disable')] [string]$Mode)
$ErrorActionPreference = 'Stop'
$startup = [Environment]::GetFolderPath('Startup')
$link = Join-Path $startup 'Orange Aesthetics Check-In Demo.lnk'
if ($Mode -eq 'Disable') { if(Test-Path -LiteralPath $link){Remove-Item -LiteralPath $link}; return }
$exe = Join-Path $PSScriptRoot 'OrangeAestheticsCheckIn.exe'
if (-not (Test-Path -LiteralPath $exe)) { throw 'Copy the reviewed executable into a permanent folder first.' }
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($link)
$shortcut.TargetPath = $exe
$shortcut.WorkingDirectory = $PSScriptRoot
$shortcut.Description = 'Orange Aesthetics disposable check-in demo'
$shortcut.Save()
