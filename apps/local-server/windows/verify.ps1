# Only the disposable Windows CI runner may install this test build.
$ErrorActionPreference = 'Stop'
$phase = 'preflight'
trap {
    if ($data -and (Test-Path "$data\ci-failure.txt")) {
        $reason = Get-Content "$data\ci-failure.txt" -Raw
        if ($reason -match '^[A-Z0-9_]{1,48}$') { Write-Output "::error::Storage initialization $reason" }
    }
    Write-Output "::error::Isolated service verification failed during $phase at line $($_.InvocationInfo.ScriptLineNumber)"
    break
}
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows') { throw 'Hosted Windows CI required' }
$name = 'SigmaERPIsolatedCI'
$root = Join-Path ([Environment]::GetFolderPath('ProgramFiles')) $name
$data = Join-Path ([Environment]::GetFolderPath('CommonApplicationData')) $name
if ((Test-Path $root) -or (Test-Path $data) -or (Get-Service $name -ErrorAction SilentlyContinue)) { throw 'Existing installation' }
function Invoke-ServiceControl {
    & "$env:SystemRoot\System32\sc.exe" @args
    if ($LASTEXITCODE) { throw 'Service control failed' }
}
function Assert-ServiceReady {
    for ($attempt=0; $attempt -lt 60; $attempt++) {
        try {
            $response = Invoke-RestMethod http://127.0.0.1:3198/api/v1/ready -TimeoutSec 2
            if ($response.status -eq 'available' -and (Get-Service $name).Status -eq 'Running') { return }
        } catch {}
        Start-Sleep -Seconds 2
    }
    throw 'Service unavailable'
}
$exe = Join-Path $root 'Host.exe'
$account = "NT SERVICE\$name"
New-Item -ItemType Directory -Path $root, $data | Out-Null
$phase = 'payload and host compilation'
Copy-Item -Path 'dist/service-ci/*' -Destination $root -Recurse
& "$env:SystemRoot\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:exe /define:ISOLATED_TEST /r:System.ServiceProcess.dll /r:System.Security.dll "/out:$exe" windows\Host.cs
if ($LASTEXITCODE) { throw 'Host compile failed' }
$phase = 'SCM registration'
Invoke-ServiceControl create $name binPath= ('"'+$exe+'"') start= auto obj= $account
try {
    $phase = 'service identity, recovery and permissions'
    Invoke-ServiceControl sidtype $name unrestricted
    Invoke-ServiceControl failure $name reset= 86400 actions= restart/3000/restart/10000/none/0
    & icacls.exe $data /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' ($account + ":(OI)(CI)M")
    if ($LASTEXITCODE) { throw 'ACL failure' }
    if ($env:SIGMA_CIPHER_CI -eq '1') {
        $phase = 'SQLCipher service vault'
        # Preserve the host's first-run empty-directory guard.
        $encrypted = $data + '-Encrypted'
        if (Test-Path $encrypted) { throw 'Unexpected test database' }
        New-Item -ItemType Directory -Path $encrypted | Out-Null
        & icacls.exe $encrypted /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' ($account + ":(OI)(CI)F")
        if ($LASTEXITCODE) { throw 'Vault ACL failure' }
        $vaultExe = Join-Path $root 'dist\Vault.exe'
        & "$env:SystemRoot\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /r:System.Security.dll "/out:$vaultExe" windows\Vault.cs
        if ($LASTEXITCODE) { throw 'Vault compile failed' }
        & $vaultExe open
        if ($LASTEXITCODE -ne 5) { throw 'Caller outside the service identity' }
        $global:LASTEXITCODE = 0
        $phase = 'trusted one-time reservation'
        $config = [Console]::ReadLine() | ConvertFrom-Json
        if ($config.bootstrap -cnotmatch '^[a-f0-9]{64}
    }
    $phase = 'first start'
    Start-Service $name
    Assert-ServiceReady
    $phase = 'readiness and access controls'
    $vault = Join-Path $data 'local-access.dpapi'
    $before = (Get-FileHash $vault).Hash
    $denied = Invoke-WebRequest http://127.0.0.1:3198/api/v1/local/storage -SkipHttpErrorCheck
    if ($denied.StatusCode -ne 401) { throw 'Storage access was not protected' }
    $server = Get-CimInstance Win32_Service -Filter "Name='$name'"
    if ($server.StartName -ne $account -or $server.StartMode -ne 'Auto') { throw 'Incorrect service identity' }
    $witness = Join-Path $data 'test-restart-id'
    $created = (Get-FileHash $witness).Hash
    if ($env:SIGMA_CIPHER_CI -eq '1') {
        Write-Output 'SIGMA_CONTROL_READY'
        if ([Console]::ReadLine() -ne 'restart') { throw 'Missing desktop acknowledgement' }
    }
    $phase = 'duplicate start'
    & sc.exe start $name
    if ($LASTEXITCODE -ne 1056) { throw 'Expected duplicate start rejection' }
    $global:LASTEXITCODE = 0
    $phase = 'child recovery'
    $child = @(Get-CimInstance Win32_Process -Filter "ParentProcessId=$($server.ProcessId) AND Name='node.exe'")
    if ($child.Count -ne 1 -or $child[0].ExecutablePath -ne (Join-Path $root 'node.exe')) { throw 'Unexpected worker' }
    Stop-Process -Id $child[0].ProcessId -Force
    Start-Sleep -Seconds 6
    Assert-ServiceReady
    if ((Get-CimInstance Win32_Service -Filter "Name='$name'").ProcessId -eq $server.ProcessId) { throw 'Host did not recover' }
    if ($env:SIGMA_CIPHER_CI -eq '1') {
        Write-Output 'SIGMA_CONTROL_OFFLINE'
        if ([Console]::ReadLine() -ne 'online') { throw 'Missing online acknowledgement' }
    }
    $phase = 'stop and restart'
    Stop-Service $name
    Start-Service $name
    Assert-ServiceReady
    if ((Get-FileHash $witness).Hash -ne $created) { throw 'Database replaced' }
    if ((Get-FileHash $vault).Hash -ne $before) { throw 'Machine vault replaced' }
} finally {
    Stop-Service $name -ErrorAction SilentlyContinue
    Invoke-ServiceControl delete $name
}
if (!(Test-Path $witness) -or !(Test-Path $vault)) { throw 'Uninstall removed recovery evidence' }
Write-Output 'Service installation, duplicate prevention, recovery, restart and removal passed.'
) { throw 'Missing reservation' }
        $reservation = $encrypted + '-Enrollment'
        if (Test-Path $reservation) { throw 'Existing reservation' }
        New-Item -ItemType Directory -Path $reservation | Out-Null
        & icacls.exe $reservation /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F'
        if ($LASTEXITCODE) { throw 'Reservation ACL failure' }
        $sid = ([Security.Principal.NTAccount]::new($account)).Translate([Security.Principal.SecurityIdentifier])
        $entropy = [byte[]]::new($sid.BinaryLength)
        $sid.GetBinaryForm($entropy,0)
        $plain = [Text.Encoding]::ASCII.GetBytes($config.bootstrap)
        try {
            $sealed = [Security.Cryptography.ProtectedData]::Protect($plain,$entropy,[Security.Cryptography.DataProtectionScope]::LocalMachine)
            [IO.File]::WriteAllBytes((Join-Path $reservation 'bootstrap.dpapi'),$sealed)
        } finally { [Array]::Clear($plain,0,$plain.Length) }
        & icacls.exe $reservation /grant:r ($account + ":(OI)(CI)RX")
        if ($LASTEXITCODE) { throw 'Reservation grant failed' }
        & icacls.exe $reservation /remove:g '*S-1-5-32-544'
        if ($LASTEXITCODE) { throw 'Reservation isolation failed' }
        $config.manifest | ConvertTo-Json -Depth 5 | Set-Content (Join-Path $root 'dist\ci-binding.json') -Encoding ascii
        $config = $null
    }
    $phase = 'first start'
    Start-Service $name
    Assert-ServiceReady
    $phase = 'readiness and access controls'
    $vault = Join-Path $data 'local-access.dpapi'
    $before = (Get-FileHash $vault).Hash
    $denied = Invoke-WebRequest http://127.0.0.1:3198/api/v1/local/storage -SkipHttpErrorCheck
    if ($denied.StatusCode -ne 401) { throw 'Storage access was not protected' }
    $server = Get-CimInstance Win32_Service -Filter "Name='$name'"
    if ($server.StartName -ne $account -or $server.StartMode -ne 'Auto') { throw 'Incorrect service identity' }
    $witness = Join-Path $data 'test-restart-id'
    $created = (Get-FileHash $witness).Hash
    if ($env:SIGMA_CIPHER_CI -eq '1') {
        Write-Output 'SIGMA_CONTROL_READY'
        if ([Console]::ReadLine() -ne 'restart') { throw 'Missing desktop acknowledgement' }
    }
    $phase = 'duplicate start'
    & sc.exe start $name
    if ($LASTEXITCODE -ne 1056) { throw 'Expected duplicate start rejection' }
    $global:LASTEXITCODE = 0
    $phase = 'child recovery'
    $child = @(Get-CimInstance Win32_Process -Filter "ParentProcessId=$($server.ProcessId) AND Name='node.exe'")
    if ($child.Count -ne 1 -or $child[0].ExecutablePath -ne (Join-Path $root 'node.exe')) { throw 'Unexpected worker' }
    Stop-Process -Id $child[0].ProcessId -Force
    Start-Sleep -Seconds 6
    Assert-ServiceReady
    if ((Get-CimInstance Win32_Service -Filter "Name='$name'").ProcessId -eq $server.ProcessId) { throw 'Host did not recover' }
    if ($env:SIGMA_CIPHER_CI -eq '1') {
        Write-Output 'SIGMA_CONTROL_OFFLINE'
        if ([Console]::ReadLine() -ne 'online') { throw 'Missing online acknowledgement' }
    }
    $phase = 'stop and restart'
    Stop-Service $name
    Start-Service $name
    Assert-ServiceReady
    if ((Get-FileHash $witness).Hash -ne $created) { throw 'Database replaced' }
    if ((Get-FileHash $vault).Hash -ne $before) { throw 'Machine vault replaced' }
} finally {
    Stop-Service $name -ErrorAction SilentlyContinue
    Invoke-ServiceControl delete $name
}
if (!(Test-Path $witness) -or !(Test-Path $vault)) { throw 'Uninstall removed recovery evidence' }
Write-Output 'Service installation, duplicate prevention, recovery, restart and removal passed.'
