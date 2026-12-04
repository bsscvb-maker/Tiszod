[CmdletBinding()]
param(
    [datetime]$DailyAt = '05:30',
    [ValidateRange(0,10)]
    [int]$TestInMinutes = 0,
    [ValidatePattern('^[A-Za-z0-9_-]+$')]
    [string]$WorkbookId = '1uC1tKyX4DnBKXH-4pIz8tm3zAvxdWr6ecrxrwUS9Hts'
)

$ErrorActionPreference = 'Stop'
$node = Get-Command node.exe -ErrorAction SilentlyContinue
$npm = Get-Command npm.cmd -ErrorAction SilentlyContinue
if (-not $node -or -not $npm) {
    throw 'Node.js LTS is required. Install it from https://nodejs.org/ and reopen PowerShell.'
}
$directory = Join-Path $env:LOCALAPPDATA 'TisZod\CreditScores'
New-Item -Path $directory -ItemType Directory -Force | Out-Null
$source = Join-Path $directory 'sync.mjs'
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'sync.mjs') -Destination $source -Force

Push-Location $directory
try {
    & $npm.Source install --no-audit --no-fund --save-exact playwright@1.58.2
    if ($LASTEXITCODE -ne 0) { throw 'Could not install Playwright.' }
    $env:TISZOD_SCORE_WORKBOOK = $WorkbookId
    & $node.Source $source --setup
    if ($LASTEXITCODE -ne 0) { throw 'The test import failed. No daily schedule was registered.' }
} finally {
    Pop-Location
}

$runner = Join-Path $directory 'run.ps1'
$nodePath = $node.Source.Replace("'", "''")
$runnerText = @"
Set-Location -LiteralPath `$PSScriptRoot
`$env:TISZOD_SCORE_WORKBOOK = '$WorkbookId'
`$log = Join-Path `$PSScriptRoot 'last-run.log'
(Get-Date -Format o) | Set-Content -LiteralPath `$log
& '$nodePath' (Join-Path `$PSScriptRoot 'sync.mjs') *>> `$log
exit `$LASTEXITCODE
"@
Set-Content -LiteralPath $runner -Value $runnerText -Encoding UTF8

$action = New-ScheduledTaskAction -Execute (Join-Path $PSHOME 'powershell.exe') -Argument ('-NoProfile -File "{0}"' -f $runner)
$triggers = @(New-ScheduledTaskTrigger -Daily -At $DailyAt)
if ($TestInMinutes -gt 0) {
    $testAt = (Get-Date).AddMinutes($TestInMinutes)
    $triggers += New-ScheduledTaskTrigger -Once -At $testAt
}
$principal = New-ScheduledTaskPrincipal -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 5)
Register-ScheduledTask -TaskName 'TisZod Credit Karma Daily Sync' -Action $action -Trigger $triggers -Principal $principal -Settings $settings -Force | Out-Null
if ($TestInMinutes -gt 0) {
    Write-Host ('One-time scheduler test set for {0} PC time.' -f $testAt.ToString('h:mm:ss tt'))
}
Write-Host ('Verified one import and scheduled daily updates at {0} PC time.' -f $DailyAt.ToString('h:mm tt'))
