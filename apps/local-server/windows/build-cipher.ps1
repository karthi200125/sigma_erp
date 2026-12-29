# Run from repository root on Windows x64 with VS 2022 C++, Strawberry Perl and Node 24.14.0.
$ErrorActionPreference = 'Stop'
$root = (Get-Location).Path
$work = Join-Path $root '.turbo\sqlcipher'
$driver = Join-Path $root 'apps\local-server\node_modules\better-sqlite3'
function Assert-Hash($Path, $Hash) {
    if ((Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash -ne $Hash) { throw "Unexpected input $Path" }
}
function Get-PinnedFile($Url,$File,$Hash) {
    if (!(Test-Path $File)) {
        & curl.exe -fsSL --retry 3 $Url -o $File
        if ($LASTEXITCODE) { throw "Download failed $File" }
    }
    Assert-Hash $File $Hash
}
function Invoke-Build($Tool) {
    & $Tool @args
    if ($LASTEXITCODE) { throw "Failed $Tool ($LASTEXITCODE)" }
}
if ((node -p "process.platform+'-'+process.arch+'-'+process.versions.modules") -ne 'win32-x64-137') { throw 'Windows Node ABI 137 required' }
Assert-Hash (Get-Command node.exe).Source '63c259c81e5d472b5f11c8d506070130cb04a1ecf84b80377a34ed6ec9048088'
if ((Get-Content "$driver\package.json" -Raw | ConvertFrom-Json).version -ne '12.11.1') { throw 'Unreviewed driver' }
$vs = & "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe" -latest -version '[17,18)' -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if (!$vs) { throw 'VS 2022 build tools required' }
Import-Module "$vs\Common7\Tools\Microsoft.VisualStudio.DevShell.dll"
Enter-VsDevShell -VsInstallPath $vs -SkipAutomaticLocation -DevCmdArguments '-arch=x64 -host_arch=x64'
Push-Location $work
try {
    foreach ($line in Get-Content source/hashes.txt) {
        if ($line -notmatch '^([0-9a-f]{64})  (sqlite3\.[ch])$') { throw 'Invalid manifest' }
        Assert-Hash "source\$($Matches[2])" $Matches[1]
    }
    Get-PinnedFile 'https://nodejs.org/dist/v24.14.0/node-v24.14.0-headers.tar.gz' headers.tgz 'bc1505c8e2b2b1f7b7cf3808bf53691e5d110c816d1bc1a48075195c5dcafe05'
    Get-PinnedFile 'https://nodejs.org/dist/v24.14.0/win-x64/node.lib' node.lib '35fcdd35d3d22e283c0e2e095cc43ef676301bb85f950c344a73d59231bd7e61'
    Invoke-Build tar.exe -xzf headers.tgz
    if (!(Test-Path 'crypto\libcrypto.lib')) {
        Get-PinnedFile 'https://github.com/openssl/openssl/releases/download/openssl-3.5.10/openssl-3.5.10.tar.gz' openssl.tgz '809c73022dfbda5dc7c6c6908cb838d59cbbace61c02f4e6b5cbf0b3c456ca03'
        Invoke-Build tar.exe -xzf openssl.tgz
        Push-Location openssl-3.5.10
        try {
            Invoke-Build perl.exe Configure VC-WIN64A no-asm no-shared no-tests no-apps no-module no-autoload-config
            Invoke-Build nmake.exe /s build_libs
            New-Item -Force -ItemType Directory ..\crypto | Out-Null
            Copy-Item include ..\crypto -Recurse -Force
            Copy-Item LICENSE.txt,libcrypto.lib ..\crypto
        } finally { Pop-Location }
    }
    $out = New-Item -Force -ItemType Directory native
    $notices = New-Item -Force -ItemType Directory native\licenses
    Copy-Item source\LICENSE.md "$notices\SQLCipher.md" -Force
    Copy-Item source\LICENSE.txt "$notices\SQLCipher.txt" -Force
    Copy-Item source\SQLITE_LICENSE.md $notices -Force
    Copy-Item crypto\LICENSE.txt "$notices\OpenSSL.txt" -Force
    Copy-Item "$driver\LICENSE" "$notices\better-sqlite3.txt" -Force
    Invoke-Build node.exe "$root\apps\local-server\windows\patch-driver.mjs" $driver
    Invoke-Build cl.exe /nologo /O2 /MT /DNDEBUG /DSQLITE_HAS_CODEC /DSQLITE_ENABLE_COLUMN_METADATA /DSQLITE_THREADSAFE=2 /DSQLITE_TEMP_STORE=3 /DSQLCIPHER_CRYPTO_OPENSSL /DSQLITE_EXTRA_INIT=sqlcipher_extra_init /DSQLITE_EXTRA_SHUTDOWN=sqlcipher_extra_shutdown /Icrypto\include /c source\sqlite3.c
    Invoke-Build cl.exe /nologo /O2 /MT /EHsc /std:c++20 /Zc:__cplusplus /LD /DNDEBUG /DWIN32 /DBUILDING_NODE_EXTENSION /DNODE_GYP_MODULE_NAME=sigma_sqlcipher /DSQLITE_HAS_CODEC /Isource /Inode-v24.14.0\include\node src\better_sqlite3.cpp sqlite3.obj crypto\libcrypto.lib node.lib crypt32.lib advapi32.lib user32.lib ws2_32.lib bcrypt.lib gdi32.lib /link /OUT:native\sigma_sqlcipher.node
    Invoke-Build dumpbin.exe /DEPENDENTS native\sigma_sqlcipher.node
    # node.lib also exports OpenSSL. Resolve crypto from the reviewed static
    # library first, and reject accidental imports from the bundled runtime.
    $imports = & dumpbin.exe /IMPORTS native\sigma_sqlcipher.node
    if ($LASTEXITCODE -or ($imports -match '\s(EVP_|OPENSSL_|RAND_|CRYPTO_|HMAC_|ERR_|PKCS5_|OBJ_)|libcrypto.*\.dll')) { throw 'Unexpected cryptographic imports' }
    (Get-FileHash "$out\sigma_sqlcipher.node").Hash.ToLowerInvariant() | Set-Content "$out\sigma_sqlcipher.sha256" -Encoding ascii
} finally { Pop-Location }
