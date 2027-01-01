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
 if ($Action -eq 'logs') {
   Get-Content -LiteralPath (Join-Path $root 'setup.log') -Tail 40
   $registered = Test-Path -LiteralPath (Join-Path $root 'desktop\activation-v1.bin')
   $database = Test-Path -LiteralPath (Join-Path $root 'encrypted\branch.sqlite')
   Write-Host "Saved activation file present = $registered. Local database file present = $database."
   try {
     Add-Type -AssemblyName System.Security
     $sealed = [IO.File]::ReadAllBytes((Join-Path $root 'lab.dpapi'))
     $bytes = [Security.Cryptography.ProtectedData]::Unprotect($sealed,$null,'CurrentUser')
     try { $port = [int]([Text.Encoding]::UTF8.GetString($bytes) | ConvertFrom-Json).port }
     finally { [Array]::Clear($bytes, 0, $bytes.Length) }
     if ($port -lt 1024 -or $port -gt 65535) { throw 'Invalid port' }
   } catch {
     Write-Warning 'Lab configuration unavailable. Check the name and Windows account. Keep existing files.'
     return
   }
   try {
     $probe = [Net.HttpWebRequest]::Create("http://127.0.0.1:$port/api/v1/health")
     $probe.Host = "localhost:$port"
     $probe.Proxy = $null
     $probe.AllowAutoRedirect = $false
     $probe.Timeout = 5000
     $probe.ReadWriteTimeout = 5000
     $response = $probe.GetResponse()
     try {
       $reader = [IO.StreamReader]::new($response.GetResponseStream())
       $health = $reader.ReadToEnd() | ConvertFrom-Json
       if ($response.StatusCode -ne 200 -or $health.service -ne 'cloud' -or $health.status -ne 'ok') { throw 'Invalid health response' }
       Write-Host "Lab API responding at http://localhost:$port. Setup requires separate authorization."
     } finally { $response.Dispose() }
   } catch {
     Write-Warning "No healthy lab API response on port $port. Press Esc in the original console to clear a selection. If stopped, resume the same profile. Do not reactivate."
   }
   return
 }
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
 # The normal desktop build writes out/, while the lab runs .data/lab/.
 # Never launch a stale or partially built copy after source updates.
 $labOutput = 'apps/desktop/.data/lab'
 $stamp = Join-Path $labOutput 'inputs.sha256'
 $fingerprint = node scripts/lab-desktop-inputs.mjs
 if ($LASTEXITCODE -or !$fingerprint) { throw 'Cannot check desktop build inputs' }
 $current = (Test-Path -LiteralPath $stamp) -and ((Get-Content -LiteralPath $stamp -Raw).Trim() -eq $fingerprint)
 foreach ($entry in 'main/index.js','preload/index.cjs','renderer/index.html') {
   if (!(Test-Path -LiteralPath (Join-Path $labOutput $entry) -PathType Leaf)) { $current = $false }
 }
 if ($Build -or !$current) {
    Write-Host 'Building current Sigma ERP desktop for the LOCAL lab'
    pnpm --filter @saree/desktop exec electron-vite build --config electron.lab.config.ts --outDir .data/lab
    if ($LASTEXITCODE) { throw 'Desktop build failed' }
    Set-Content -LiteralPath $stamp -Value $fingerprint -Encoding Ascii
 }
 if ($Action -eq 'verify') { $Name = 'verify-' + [guid]::NewGuid().ToString('N').Substring(0,12) }
 # Keep interactive console selection outside the Node host. Only startup and exit use stdout.
 if ($Action -eq 'start' -and !(Test-Path -LiteralPath $root)) {
   Write-Host "New disposable profile $Name. Use a password manager. No staging accounts or keys."
   $pass = Read-Host 'New lab admin password (16+ characters)' -AsSecureString
   $key = Read-Host 'New separate lab MFA enrollment key (32+ characters)' -AsSecureString
   if ($pass.Length -lt 16 -or $pass.Length -gt 1024 -or $key.Length -lt 32 -or $key.Length -gt 256) { throw 'Invalid lengths' }
   try {
     $inputData = @{password=[Net.NetworkCredential]::new('',$pass).Password;enrollmentKey=[Net.NetworkCredential]::new('',$key).Password}
     if ($inputData.password -ceq $inputData.enrollmentKey) { throw 'Use different values' }
     [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(($inputData | ConvertTo-Json -Compress))) | node $runner apps/cloud-api/dev/lab.mjs $Action $Name | Out-Host
   } finally { $pass.Dispose(); $key.Dispose(); $inputData = $null }
 } else {
   if ($Action -eq 'start') { $Action='resume' }
   node $runner apps/cloud-api/dev/lab.mjs $Action $Name | Out-Host
 }
 if ($LASTEXITCODE) { throw 'Lab stopped. Check the setup log and profile name.' }
} finally { Pop-Location }
