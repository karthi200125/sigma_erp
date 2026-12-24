# Decision record

| Decision                                    | Reason                                                              | Alternative considered                                                            |
| ------------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Separate Node service, including standalone | One SQLite owner and one Node ABI for better-sqlite3 and Sharp      | Electron-native storage requires additional rebuilds and separate access controls |
| Hono and shared OpenAPI                     | One contract across two runtime adapters                            | Independently maintained routes risk drift                                        |
| Separate Drizzle dialects                   | Native migrations and explicit type mapping                         | Shared schema hides dialect differences                                           |
| Shared tokens only across platforms         | Native controls and desktop keyboard behavior can evolve separately | Universal widget layer increases coupling                                         |
| Source workspace exports                    | Type checking and bundling consume the same TS                      | Prebuilt libraries add a watch process                                            |

Open questions include identity provider, tenant provisioning, branch transfer, offline session limits, conflict policy, currency precision, Tamil translation review, signing and update hosting. Record rationale and migration impact before revising a decision.

## Phase 2.1

Keep platform and company grants in distinct tables so FK paths cannot mix scopes. Instantiate role templates per company to support custom roles. Use UUIDs and UTC milliseconds for replication. Omit all login secrets from SQLite. The Node-only PostgreSQL operator and integration tests use pg and its types as development dependencies for direct connections, transactions and bootstrap locking. Worker runtime remains Neon HTTP. Initial grants are development fixtures pending policy review.

## Phase 2.2

Keep email identity separate from membership-scoped credentials so an employee password cannot reset global access. Use opaque database-backed tokens for immediate revocation. Web Crypto PBKDF2 keeps Node native password modules out of Workers. Only the operator CLI verifies legacy scrypt records. Keep branch grants separate from company roles. Development workspace settings are server-controlled and local-only pending device activation. Session lifetimes, throttle thresholds and role scope defaults are development choices pending production approval. Use the same Cloudflare type peer for the PostgreSQL package and Worker so Drizzle column types agree.

## Phase 2.3

Keep the @saree workspace namespace, service identifiers and database names stable through the Sigma ERP branding change. Reuse the supplied artwork and token package. Isolate the portal from customer installations. Neon WebSockets enable interactive transactions and row locking for multi-record operations. Keep the HTTP adapter for existing customer routes. Prefer maintained SimpleWebAuthn and OTPAuth over custom protocol implementations. PGlite allows repeatable PostgreSQL migration and route tests without live credentials.

Approved monetary input precision is up to two decimal places with rejection of additional digits. Subscription changes, expiry enforcement, automatic renewal windows and exact seat counting remain unapproved. Do not enable them without a decision. Billing history uses immutable snapshots. No permanent customer deletion is exposed.
