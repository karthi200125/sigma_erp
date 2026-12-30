# Mandatory data protection roadmap

Phase 2.5.1 provides local transaction and snapshot primitives. The following controls are required for future releases. No backup schedule, retention period, replication durability, storage budget or recovery target is approved by this document. Finalize and test each in its delivery phase.

## Deferred backup roadmap

- Single PC installations must automatically recognize configured external SSD destinations, take encrypted backups, monitor free space and backup health, and warn clearly when no independent backup exists. Support rotating disconnected drives.
- Multi-PC branches must use independently secured LAN backup hosts for continuous or near-real-time recovery journal replication and periodic consistent snapshots. A backup host gains no write authority. Never open live SQLite files over a share.
- Synchronize promptly in near real time whenever connected. Also maintain encrypted historical cloud backups with immutable or retention-protected versions, independent credentials and restricted deletion rights. Verify integrity and exercise real restores. A synchronized copy can propagate deletions and corruption.
- Protect history against ransomware, accidental deletion and faulty software updates. Require a verified recoverable backup before risky migrations and software updates. A same-disk development snapshot alone cannot satisfy this requirement.

## Recovery

The approved first recovery path is future reconstruction from synchronized Neon records. Require explicit authorization, fence the former writer and verify company, branch and replacement authority. Build a distinct encrypted store with a fresh key. Verify completeness, integrity, transaction IDs and financial balances before enabling writes. Preserve old evidence and reconcile late transactions separately. Controlled event synchronization exists. Customer synchronization and reconstruction are unavailable. Missing synchronized history cannot be recovered from Neon. Never treat an empty store as a restore. Old-key recovery, encrypted backup restoration, historical snapshots and SSD backup are deferred.

## Windows protection

Monitor antivirus and firewall health, including Microsoft Defender and supported third-party protection. Warn when disabled or outdated. Never disable antivirus or add broad exclusions. Antivirus, synchronization and backups each have limitations. Transactions may be lost when all unsynchronized copies are destroyed.

## Phase 2.5.2A

Local encrypted snapshots retain the database key. Portable artifact protection separates purposes and authenticates identity. Recovery envelopes and portable file restoration are deferred. See [SQLCipher implementation and verification](SQLCIPHER.md).

## Phase 2.5.5

The approved reconstruction path now has a disposable implementation. Preserve all old installations and unsynchronized evidence. There is no recovery of records that never reached the cloud. See [cloud restoration](CLOUD_RESTORATION.md).
