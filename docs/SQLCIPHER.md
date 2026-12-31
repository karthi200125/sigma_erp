# Phase 2.5.2A · SQLCipher qualification

**Customer storage remains locked.** Customer release requires verified synchronization and reconstruction under a fresh local key. Both Worker flags remain disabled. There is no Neon migration, conversion of existing stores, new credential delivery or customer service installation in this phase.

## Build and trust boundary

The service owns SQLite. Electron never loads the native module. The isolated qualification bundle uses the exact Windows x64 Node 24.14.0 binary (module ABI 137) checked against the [Node release hashes](https://nodejs.org/dist/v24.14.0/SHASUMS256.txt). Changing runtime, ABI, CPU architecture or dependency versions requires a reviewed rebuild and a new run of the same suite. The Electron ABI is irrelevant to this out-of-process driver. A future installer must deliver the protected service payload intact, outside ASAR, with the release manifest verified and native dependencies checked on a clean machine. The qualification package is excluded from the desktop installer.

The build uses the repository's [better-sqlite3 12.11.1](https://github.com/WiseLibs/better-sqlite3/tree/v12.11.1) from the frozen pnpm lock. A private source copy receives a narrow constructor change requiring a 32-byte buffer and calling sqlite3_key immediately after opening. The service driver omits unkeyed backup, serialization, extension loading and unsafe-mode entry points. No key is interpolated into SQL. The stock addon remains available for isolated development tests. No package install script approval changed.

[SQLCipher Community 4.22.0](https://github.com/sqlcipher/sqlcipher/tree/v4.22.0) is generated from a pinned source archive. The compiler defines SQLITE_HAS_CODEC, SQLCIPHER_CRYPTO_OPENSSL, both SQLCipher initialization hooks, SQLITE_ENABLE_COLUMN_METADATA, SQLITE_THREADSAFE=2 and SQLITE_TEMP_STORE=3. The provider uses statically linked [OpenSSL 3.5.10](https://github.com/openssl/openssl/releases/tag/openssl-3.5.10) libcrypto and the static MSVC runtime. Build tools are required only on the build machine. Check dumpbin output and the bundled Node runtime separately before distribution. Binary hash verification assumes an authenticated installation directory. A colocated digest alone cannot establish publisher trust.

The vendor projects are maintained independently. The driver patch is maintained here. Review each upstream security advisory, review the patch against changed constructors and compile flags, and rerun the complete qualification after updates. Never substitute a differently branded encryption fork, the ordinary SQLite addon or a dynamically downloaded binary. The workflow pins build inputs, not bit-for-bit reproducibility of the hosted compiler image.

## Reproduce

Use the GitHub **SQLCipher qualification** workflow on main. Only disposable GitHub-hosted Windows runners may run the privileged installation script. The ordinary Foundation workflow continues to cover the plaintext development path and Electron regressions. To inspect or reproduce the native build without installing a service, use an isolated workspace.

1. On Ubuntu 24.04 with Tcl, make, a C compiler and OpenSSL development headers, run `bash apps/local-server/windows/cipher-source.sh` from the workspace root. Transfer the generated files under `.turbo/sqlcipher/source` to the same path in a clean Windows checkout over a trusted channel. Alternatively use the matching workflow's short-lived amalgamation artifact.
2. On Windows x64 with Visual Studio 2022 C++ build tools, Perl, PowerShell 7, Node 24.14.0 and pnpm 11.22.0 run the following as a normal user. Start with a fresh checkout and no untrusted build cache.

```powershell
pnpm install --frozen-lockfile
./apps/local-server/windows/build-cipher.ps1
node apps/local-server/windows/probe.mjs
$env:SIGMA_CIPHER_CI = '1'
try {
  pnpm --filter @saree/local-server exec vitest run src/cipher.test.ts src/foundation.test.ts src/artifacts.test.ts --maxWorkers=1 --reporter=verbose
  pnpm --filter @saree/local-server exec tsup --config tsup.service.ts
} finally {
  Remove-Item Env:SIGMA_CIPHER_CI -ErrorAction SilentlyContinue
}
```

SIGMA_CIPHER_CI selects disposable native tests and test packaging only. Do not add it to .env. SIGMA_SERVICE_TEST is private to the existing test host. No customer flag, key environment variable or additional cloud binding is required. Do not install this package manually.

## Acceptance checks

From GitHub Actions, choose **SQLCipher qualification**, **Run workflow**, select **main** and start the run. Inspect the source and cipher jobs. A successful run must pass every step below.

1. Check the provider notice for SQLCipher 4.22.0 Community, cipher status 1, OpenSSL 3.5.10, AES-256-CBC, HMAC 1 and 4096-byte pages. The probe also rejects a native constructor without a key.
2. Inspect the Drizzle and ledger step. It checks migrations, tenant binding, encrypted pages, WAL and rollback journals, memory-only temporary storage, wrong keys, ordinary SQLite rejection, snapshot tampering, transaction retries and encrypted artifacts. The setup test uses the real desktop state machine with an isolated test protector and SQLCipher. It interrupts before service startup, compares the original vault bytes and database ID after retry, and requires setup to remain incomplete.
3. Inspect the service step. It uses actual DPAPI under a dedicated Windows virtual service account on the hosted runner. It must reject the runner identity, start automatically configured, reject an unauthorized HTTP request and duplicate startup, recover from a terminated Node child, stop and start with the original database witness, and preserve the test evidence on service removal. These checks exercise SCM restarts. A full Windows reboot remains untested.
4. Review the two SIGMA_MEASURE notices for timings. For the desktop path, run `pnpm --filter @saree/desktop e2e` on Windows with the existing disposable profile. The normal customer storage gate must stay closed. Do not use a real activation or registration to run these checks.

If the helper cannot verify the virtual account or directory permissions, review the installation ACL and service identity. On pipe failure check that the signed service payload and helper are from the same build. On DPAPI, identity, integrity or marker failure, preserve the complete store for authorized recovery. Never delete a vault, change its ACL to grant interactive access or create a replacement database as a troubleshooting step.

## Storage and recovery

The runtime verifies binary digest, key ABI, SQLCipher edition/version, provider version, cipher status, AES-256-CBC, HMAC, in-memory temporary storage and a real schema read. SQLCipher [authenticates database pages and encrypts page data in journals and WAL](https://www.zetetic.net/sqlcipher/design/). Metadata such as file size, timing, paths, WAL framing and shared-memory indexing can remain visible. SQLCipher cannot stop a privileged process reading a live database.

The isolated service gets an independent random master per empty authorized store. Windows machine DPAPI protects the master and a digest of the complete validated binding, including company, branch, device, installation and license. The helper verifies the virtual service SID and protected ACL. It uses anonymous process pipes and never passes plaintext keys as arguments or environment variables. Machine [DPAPI](https://learn.microsoft.com/en-us/windows/win32/api/dpapi/nf-dpapi-cryptprotectdata) depends on restrictive file access. Administrators and SYSTEM can take control of the process. Buffers are cleared at ownership boundaries where possible. JavaScript, OS paging and native copies preclude guaranteed erasure.

HKDF-SHA256 separates the database input from document, attachment and backup purposes. SQLCipher uses its own salt and version 4 defaults. The service reuses existing migrations, identity checks, exclusive ownership, integrity checks, FULL durability, foreign keys, transactional outbox and retry IDs. An explicit WAL checkpoint and exclusive ciphertext copy create the encrypted snapshot. Verification reopens it using the keyed provider and validates page authentication, SQLite integrity, foreign keys and checkpoint metadata. A failed checkpoint cannot yield an accepted snapshot. Never copy a live database externally.

Documents, attachments and portable backup envelopes use AES-256-GCM with fresh random salt and nonce, authenticated version, purpose and caller-supplied object identity. Use trusted unique object identifiers and immutable revisions in protected directories. The primitive publishes only ciphertext via flushed temporary files and no-replace hard links. Reject failed authentication before returning plaintext. The API handles bounded in-memory buffers. Streaming large archives, backup scheduling, retention, independent key custody and full restoration remain separate work.

Customer setup remains locked. The controlled installer exercises the encrypted path. The isolated service reopens the existing sealed master and checks the database's scope on each startup. Preserve the entire directory on unexpected artifacts, missing keys, corrupted data, partial migrations or mismatched identity. Never initialize over an existing store. Manual recovery review is required for ambiguous intermediate files.

The [approved recovery architecture](DATA_PROTECTION.md#recovery) defers key escrow and portable file restoration. Never rely on DPAPI after loss of the original machine.

## Windows qualification results

[Windows Server 2022 job at fba4cc3](https://github.com/karthi200125/sigma_erp/actions/runs/52556054508/job/162610936421) passed the native build, version and missing-key probe, encrypted database and setup retry tests, and the actual service-account checks above. The isolated helper receives only system paths from the protected host environment. Keep SystemRoot, SystemDrive, ProgramData and ALLUSERSPROFILE consistent. The helper checks the common application data location against ProgramData. The earlier restricted environment failed during first startup. The passing run included both additional path variables, so it does not establish which variable alone was sufficient.

Elapsed milliseconds from one disposable run of the same synthetic workload on each engine. Values cover the whole row.

| Operation                                                        | Development SQLite | SQLCipher |
| ---------------------------------------------------------------- | -----------------: | --------: |
| Initialize, migrate, bind and verify                             |              42.49 |    259.39 |
| Create ledger and index, insert 100,000 rolls in one transaction |             346.76 |    322.73 |
| 20 grouped ledger scans over 500 parties                         |             580.48 |  1,261.08 |
| 200 single-row commits                                           |             679.59 |    611.54 |
| 750 indexed reads and 250 commits from eight queued clients      |             764.36 |    749.20 |

Initialization included keyed open and excluded provider construction, service startup and DPAPI. The synchronous service serializes work on one exclusive connection. The mixed test measures interleaving, not parallel writers. The first engine can pay the drive verification cost before the process caches it. The build uses static OpenSSL without assembly optimizations. Startup and ledger scans took longer with encryption. Small advantages on other rows may reflect disk and runner variability. Repeat on supported hardware with representative data and multiple samples before setting a performance target.

## Distribution notices

[Zetetic permits commercial closed-source distribution](https://www.zetetic.net/sqlcipher/community/) under its BSD-style conditions. Reproduce the complete [SQLCipher copyright](SQLCipher-LICENSE.txt), conditions and disclaimer prominently in customer-accessible application notices and accompanying documentation. Preserve the SQLite public-domain notice, the better-sqlite3 MIT notice and [OpenSSL Apache 2.0 license](https://openssl-library.org/source/license/), applicable notices and change information. The build collects these texts in the native licenses directory. The final distribution must also include Node and other bundled dependency notices. No customer package is released here.

## Developer laptop

The [lab](LOCAL_LAB.md) consumes the tested Windows qualification artifact with its license notices, checks the pinned ABI and provider, reuses the encrypted provisioning and integrity checks and supplies a current-user DPAPI protector. Keep native artifacts in the ignored development cache. Customer distribution still requires packaging, provenance and service-account review.
