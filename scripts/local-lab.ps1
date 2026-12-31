[CmdletBinding()]
param(
 [ValidatePattern('^[a-z][a-z0-9-]{0,30}$')][string]$Name = 'mill',
 [ValidateSet('start','resume','reset','logs','verify')][string]$Action = 'start',
 [switch]$Build
)
$ErrorActionPreference = 'Stop'
$Name = $Name.ToLowerInvariant()
$root = Join-Path $env:LOCALAPPDATA "SigmaERP-Lab\$Name"
Push-Location (Split-Path $PSScriptRoot -Parent)
try {
 if ($Action -eq 'logs') { Get-Content -LiteralPath (Join-Path $root 'setup.log') -Tail 40; return }
 if ((node -p "process.platform+'-'+process.arch+'-'+process.versions.node") -ne 'win32-x64-24.14.0') { throw 'Use Node 24.14.0 x64 on Windows' }
 $runner = 'packages/db-postgres/node_modules/tsx/dist/cli.mjs'
 if (!(Test-Path $runner)) { throw 'Run pnpm install --frozen-lockfile first' }
 if ($Action -eq 'reset') {
   $answer = Read-Host "Stop the lab first. Type ARCHIVE-$Name to archive this entire disposable profile including its cloud, without deletion"
   if ($answer -cne "ARCHIVE-$Name") { throw 'Cancelled' }
   node $runner apps/cloud-api/dev/lab.mjs reset $Name $answer
   if ($LASTEXITCODE) { throw 'Archive refused' }
   return
 }
 node scripts/lab-driver.mjs
 if ($LASTEXITCODE) { throw 'SQLCipher not ready' }
 if ($Build -or !(Test-Path apps/admin/dist/index.html)) {
    pnpm --filter @saree/admin build
    if ($LASTEXITCODE) { throw 'Admin build failed' }
 }
 if ($Build -or !(Test-Path apps/desktop/.data/lab/main/index.js)) {
    pnpm --filter @saree/desktop exec electron-vite build --config electron.lab.config.ts --outDir .data/lab
    if ($LASTEXITCODE) { throw 'Desktop build failed' }
 }
 if ($Action -eq 'verify') { $Name = 'verify-' + [guid]::NewGuid().ToString('N').Substring(0,12) }
 if ($Action -eq 'start' -and !(Test-Path -LiteralPath $root)) {
   Write-Host "New disposable profile $Name. Use a password manager. No staging accounts or keys."
   $pass = Read-Host 'New lab admin password (16+ characters)' -AsSecureString
   $key = Read-Host 'New separate lab MFA enrollment key (32+ characters)' -AsSecureString
   if ($pass.Length -lt 16 -or $pass.Length -gt 1024 -or $key.Length -lt 32 -or $key.Length -gt 256) { throw 'Invalid lengths' }
   try {
     $inputData = @{password=[Net.NetworkCredential]::new('',$pass).Password;enrollmentKey=[Net.NetworkCredential]::new('',$key).Password}
     if ($inputData.password -ceq $inputData.enrollmentKey) { throw 'Use different values' }
     [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(($inputData | ConvertTo-Json -Compress))) | node $runner apps/cloud-api/dev/lab.mjs $Action $Name
   } finally { $pass.Dispose(); $key.Dispose(); $inputData = $null }
 } else {
   if ($Action -eq 'start') { $Action='resume' }
   node $runner apps/cloud-api/dev/lab.mjs $Action $Name
 }
 if ($LASTEXITCODE) { throw 'Lab stopped. Check the setup log and profile name.' }
} finally { Pop-Location }
