# Workstation connectivity (Phase 2.5.3)

## Scope

The controlled Windows installer hosts the LAN listener. Production installation remains locked. Neither staging feature gate nor migration 0008 is enabled by this work. The ordinary local-server command has no LAN listener. There is no LAN business mutation, employee sign-in, owner sign-in, cloud synchronization or restoration API in this phase.

A workstation uses the existing desktop registration. Its designated local branch selects a single authoritative Main Server. It never opens a business database. Pairing provides device transport only. It confers no employee permissions, module rights or access to other branches. A new registration, different branch or replacement server requires an online assignment and a fresh signed scope. Ordinary IP changes need no reactivation.

## Trust and transport

- During authorized online refresh, the Worker can include a separately signed LAN ticket inside an existing signed offline grant. The ticket has a separate signing context, the grant's validity, a role, a digest of the device ID, a digest of company, branch and authoritative server IDs, and a key binding. The existing offline signing and verification keys are reused. Older grants remain valid for their original purposes.
- A workstation ticket requires an offline-entitled LOCAL desktop, active registration, enrollment enabled and a server with trusted completion. Only the service credential route can issue a SERVER ticket, on completion or after it. A desktop bearer credential cannot authorize a server identity. An online refresh is required before first use. Refresh retains existing expiry and denial policy.
- The workstation generates an Ed25519 key in Electron main. Electron safeStorage protects the key, last authenticated address and pinned server certificate per installation. Renderer IPC permits only connection status, status subscription and a manual local address. Desktop activation credentials and cached private keys never go to a discovered address.
- The service stores its TLS private key and certificate in an authenticated encrypted artifact under its machine key. The server ticket binds the SHA-256 fingerprint of the exact certificate. The initial TLS 1.3 WebSocket upgrade is unauthenticated because discovery provides no trusted CA. The only accepted first message is the signed server ticket. Before sending proof the workstation verifies the pinned cloud signature, clock, role, scope, certificate fingerprint and any saved pin. The service verifies the workstation ticket and Ed25519 proof over this connection's [TLS exporter](https://nodejs.org/api/tls.html#tlssocketexportkeyingmateriallength-label-context). Replaying the proof on another socket cannot establish a session.
- The server issues a random session token over the paired socket. HTTPS GET /api/v1/lan/revision uses the authenticated certificate as the TLS trust anchor and checks its fingerprint again. The server checks the live WebSocket session, source address, local authority, peer restrictions and expiry. Browser-originated requests are rejected. The local management API stays on loopback.
- Online service refresh includes blocked and revoked workstation digests for the branch. The protected cache retains these denials. Requests and notifications recheck permissions, with an idle heartbeat every three seconds. A workstation losing authorization closes its connection. A disconnected peer cannot learn a new cloud denial immediately. Existing signed validity bounds offline operation. No local action extends it.

## Network and consistency

The server advertises an opaque DNS-SD instance of _sigma-erp._tcp.local on mDNS UDP 5353. Only private IPv4 interfaces approved during installation can run the branch listener on TCP 3199. The workstation checks the record chain, source address, local subnet and fixed port, then checks cryptographic identity. Multiple addresses for the same authenticated certificate count as one server. Multiple distinct authenticated servers require manual selection. Invalid hints never replace a saved pairing. A manual address must be an on-link private IPv4 literal. No URL, hostname, custom port, router mapping or public IP is required.

The isolated PowerShell installer scopes [inbound rules](https://learn.microsoft.com/powershell/module/netsecurity/new-netfirewallrule) to the service Node executable, Private profile, selected interfaces and LocalSubnet. Edge traversal is blocked. UDP is restricted to the mDNS multicast destination. Rules are removed during test cleanup. Without private interfaces, only disabled rules are exercised. The test-only loopback endpoint permits same-runner verification. Guest Wi-Fi isolation, multicast suppression, adapter changes or inbound workstation firewall policy may require network administrator review. Do not disable the firewall.

Only the existing authoritative commit path writes local data. After a successful new outbox transaction, a notification invalidates the paired workstations' revision. A rollback or deduplicated retry produces no new notification. Clients coalesce refreshes, request the current committed sequence and repeat the read after reconnect. The current UI shows connection state and the branch revision. No business records are broadcast. Future data screens must fetch permitted records with independent user authorization. A disconnected client has no local write queue or conflicting database.

## Reproduce verification

1. In GitHub Actions select SQLCipher qualification, Run workflow, main. The hosted Windows job uses disposable registrations and PostgreSQL, an actual SCM service and SQLCipher. No developer elevation or customer credentials are required.
2. Inspect the native transaction step for SIGMA_LAN. It measures three concurrent authenticated loopback connections, then 20 sequential server commits through revision observation by all clients. Durations include polling and scheduling. The simultaneous write test uses the server repository. It also checks missed updates, duplicate requests, a restarted listener, revoked access, foreign scope, mismatched pins, invalid keys and expired tickets.
3. Inspect the service step for SIGMA_PRIVATE_INTERFACES. The service and workstation use separate runtime contexts on the same machine. The controlled harness simulates changed discovery addresses while connecting to a real loopback TLS endpoint. A separate test sends actual multicast DNS packets via the loopback adapter. An offline restart and later online block exercise the device authorization path.
4. Run the following from the workspace root with a normal account for local regressions.

```powershell
pnpm install --frozen-lockfile
pnpm --filter @saree/local-server exec vitest run src/foundation.test.ts --maxWorkers=1 --reporter=verbose
pnpm --filter @saree/cloud-api exec vitest run tests/devices.test.ts
pnpm --filter @saree/desktop test
pnpm --filter @saree/desktop e2e
```

## Measured example

The [Windows SQLCipher run at f0a18e7](https://github.com/karthi200125/sigma_erp/actions/runs/52659943622/job/162965591433) paired three loopback clients in 24.54 ms. Over 20 single commits the median time to observe the revision on all clients was 15.61 ms and the 95th percentile was 20.32 ms. Connection timing excludes discovery, certificate creation and the subsequent HTTPS read. These are single-run local measurements. The runner reported zero Private adapters, so firewall rules were created disabled and removed. No physical network throughput or latency claim follows from this result.

## Physical LAN acceptance pending

Use a separately authorized disposable multi-PC installation once a trusted installer is available. Never use customer data or enable staging flags to run this checklist.

1. On a Private network, provision one offline-entitled Main Server and two eligible workstations under a disposable company and branch. Verify the rules, registration stage and single database.
2. Enter each activation code in the same desktop app while online. Select Continue Setup. Verify automatic connection, then try a different company's registration and confirm denial.
3. Suppress multicast on the test network. Enter the server's private IPv4 address on a workstation and verify pairing. Try an unrelated private host and public address. Neither may grant access.
4. Disconnect internet while retaining LAN. Restart the apps and service, change the server's DHCP address, restore multicast and confirm reconnection. Interrupt one workstation during controlled test commits. Verify its revision catches up without duplicate commits.
5. Reconnect the cloud, block one workstation and verify loss of access after refresh. Verify expiry while disconnected and that a different workstation remains unaffected. Record latency, firewall behavior and adapter details before release.

## Change delivery

[Engineering](ENGINEERING.md) covers post-commit coalescing, duplicate suppression and reconciliation. Verify an interrupted link rereads current state even if the revision matches. A hint cannot grant access or acknowledge synchronization.

## Single laptop boundary

The [development lab](LOCAL_LAB.md) limits HTTP to loopback and provisions no firewall rule. Use the existing isolated Windows harness for authenticated multi-client tests. A separate laptop lab does not share the first lab's cloud or trust roots. Physical multi-PC testing requires a separately reviewed LAN-enabled host and authorization for network changes.
