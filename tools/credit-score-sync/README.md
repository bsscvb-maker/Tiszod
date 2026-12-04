# TisZod daily credit score import

Run the following in Windows PowerShell on the personal PC. The PC needs Google Chrome and Node.js LTS.

```powershell
$syncSetup = Join-Path $env:LOCALAPPDATA 'TisZod\CreditScoreSetup'
New-Item -ItemType Directory -Path $syncSetup -Force | Out-Null
$syncRelease = 'https://raw.githubusercontent.com/bsscvb-maker/Tiszod/f3b69a44ce9e4f946f6d62c1a2e7cf786080a089/tools/credit-score-sync'
Invoke-WebRequest "$syncRelease/install.ps1" -OutFile (Join-Path $syncSetup 'install.ps1')
Invoke-WebRequest "$syncRelease/sync.mjs" -OutFile (Join-Path $syncSetup 'sync.mjs')
& (Join-Path $syncSetup 'install.ps1')
```

The setup opens a dedicated Chrome profile. Sign in to Credit Karma and the Google account that can edit the private workbook if prompted. The installer first requires a verified import of both scores, then registers **TisZod Credit Karma Daily Sync** in Windows Task Scheduler. It defaults to 7:00 a.m. in the PC's time zone and runs under the signed-in Windows user. Use `-DailyAt '08:15'` on the installer to choose a different time.

The job stores the two current scores, the last successful import timestamp, and the preceding scores in the private workbook. Its last-run log is in `%LOCALAPPDATA%\TisZod\CreditScores\last-run.log`. To verify the job after installation, use **Run** on the task in Task Scheduler and check the log and Finance timestamp. If a site requires a fresh sign-in, rerun the installer to reopen the dedicated profile. This flow depends on the signed-in websites continuing to expose the bureau scores and workbook controls.
