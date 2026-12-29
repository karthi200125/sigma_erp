# Mandatory data protection roadmap

Phase 2.5.1 provides local transaction and snapshot primitives. The following controls are required for future releases. No backup schedule, retention period, replication durability, storage budget or recovery target is approved by this document. Finalize and test each in its delivery phase.

## Independent copies

- Single PC installations must automatically recognize configured external SSD destinations, take encrypted backups, monitor free space and backup health, and warn clearly when no independent backup exists. Support rotating disconnected drives.
- Multi-PC branches must use independently secured LAN backup hosts for continuous or near-real-time recovery journal replication and periodic consistent snapshots. A backup host gains no write authority. Never open live SQLite files over a share.
- Synchronize promptly in near real time whenever connected. Also maintain encrypted historical cloud backups with immutable or retention-protected versions, independent credentials and restricted deletion rights. Verify integrity and exercise real restores. A synchronized copy can propagate deletions and corruption.
- Protect history against ransomware, accidental deletion and faulty software updates. Require a verified recoverable backup before risky migrations and software updates. A same-disk development snapshot alone cannot satisfy this requirement.

## Recovery

Authorize Main Server replacement, fence the former writer, recover encryption keys through an independently authorized recovery process, and verify identity and integrity of local or cloud restore sources. Restore the snapshot and replay surviving unsynchronized transactions with durable transaction IDs and duplicate checks. Quarantine and reconcile late old-server transactions under controlled review. Verify database integrity and financial balances before reopening writes and safely reconnecting existing workstations. Exercise key loss, theft, partial journals and interrupted restores.

## Windows protection

Monitor antivirus and firewall health, including Microsoft Defender and supported third-party protection. Warn when disabled or outdated. Never disable antivirus or add broad exclusions. Antivirus, synchronization and backups each have limitations. Transactions may be lost when all unsynchronized copies are destroyed.

## Phase 2.5.2A

Local encrypted snapshots retain the database key. Portable artifact protection separates purposes and authenticates identity. A separate recovery envelope and restore drill are mandatory before any customer use. See [SQLCipher implementation and verification](SQLCIPHER.md).
