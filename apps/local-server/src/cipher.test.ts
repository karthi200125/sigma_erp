import { randomBytes, randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it, expect } from 'vitest'
import Database from 'better-sqlite3'
import { configure } from '../../desktop/src/main/setup'
import { authority } from '@saree/db-sqlite'
import { withMaster, type Protector } from './provision'
import { seal, unseal } from './artifacts'
import { cipherProvider } from './cipher'
import { openStorage, integrity } from './storage'

const windows = it.runIf(process.env.SIGMA_CIPHER_CI === '1')
const id = randomUUID
const binding = {
  companyId: id(),
  branchId: id(),
  licenseId: id(),
  installationId: id(),
  deviceId: id(),
  kind: 'SERVER',
  deploymentMode: 'LOCAL',
} as const

windows(
  'requires the keyed provider, encrypts pages, WAL, journals and rejects corruption',
  () => {
    const dir = mkdtempSync(join(tmpdir(), 'sigma-cipher-')),
      file = join(dir, 'branch.sqlite')
    const master = randomBytes(32),
      provider = cipherProvider(master)
    const marker = 'SILK-' + id()
    try {
      const storage = openStorage(dir, binding, provider)
      try {
        const db = storage.db.$client
        expect(db.pragma('temp_store', { simple: true })).toBe(2)
        expect(db.pragma('foreign_keys', { simple: true })).toBe(1)
        expect(db.pragma('journal_mode', { simple: true })).toBe('wal')
        db.exec(
          'CREATE TABLE fabric(id TEXT PRIMARY KEY, batch TEXT);CREATE TEMP TABLE sort_buffer(batch TEXT)',
        )
        db.prepare('INSERT INTO fabric VALUES(?,?)').run(id(), marker)
        db.prepare('INSERT INTO sort_buffer VALUES(?)').run(marker)
        const wal = readFileSync(file + '-wal')
        expect(wal.length).toBeGreaterThan(32)
        expect(wal.includes(marker)).toBe(false)
        expect(() => openStorage(dir, binding, provider)).toThrow()
        const snapshot = storage.snapshot()
        const bytes = readFileSync(snapshot.file)
        expect(bytes.includes(marker) || bytes.includes('SQLite format 3')).toBe(false)
        bytes[128] = bytes[128]! ^ 1
        writeFileSync(snapshot.file, bytes)
        expect(() => provider.open(snapshot.file, true)).toThrow()
      } finally {
        storage.close()
      }
      expect(readFileSync(file).includes(marker)).toBe(false)
      const plain = new Database(file, { readonly: true })
      try {
        expect(() => plain.prepare('select * from sqlite_schema').all()).toThrow()
      } finally {
        plain.close()
      }
      const bad = cipherProvider(randomBytes(32))
      try {
        expect(() => bad.open(file, true)).toThrow()
      } finally {
        bad.destroy()
      }
      const same = provider.open(file)
      try {
        expect(same.prepare('SELECT batch FROM fabric').pluck().get()).toBe(marker)
        expect(same.pragma('journal_mode=DELETE', { simple: true })).toBe('delete')
        same.exec("BEGIN IMMEDIATE;UPDATE fabric SET batch='changed'")
        const journal = readFileSync(file + '-journal')
        expect(journal.length).toBeGreaterThan(512)
        expect(journal.includes(marker)).toBe(false)
        same.exec('ROLLBACK')
        integrity(same)
      } finally {
        same.close()
      }
    } finally {
      provider.destroy()
      master.fill(0)
      rmSync(dir, { recursive: true, force: true, maxRetries: 4 })
    }
  },
  120000,
)

windows(
  'rechecks encrypted storage after setup interruption without reporting readiness',
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sigma-resume-'))
    const wrapping = randomBytes(32)
    const protect: Protector = (op, b) =>
      op === 'seal' ? seal(wrapping, 'backup', 'test', b) : unseal(wrapping, 'backup', 'test', b)
    const workspace = {
      ...binding,
      serverId: binding.deviceId,
      company: 'Test',
      companyCode: 'T',
      branch: 'Main',
      plan: 'Test',
      subscription: 'ACTIVE',
      readOnly: false,
      ends: new Date(Date.now() + 60000).toISOString(),
      entitlements: {
        maxBranches: 1,
        maxEmployees: 1,
        maxDevices: 1,
        storageMB: 1,
        offline: true,
        mobile: false,
        modules: '',
      },
    } as const
    const databases: string[] = []
    let saved: Parameters<typeof configure>[1]
    const run = () =>
      configure(
        workspace,
        saved,
        async (state) => {
          saved = state
        },
        () => {},
        async (step) => {
          if (step === 'storage')
            withMaster(dir, binding, protect, (key) => {
              const provider = cipherProvider(key)
              try {
                const storage = openStorage(dir, binding, provider)
                try {
                  databases.push(storage.db.select().from(authority).get()!.databaseId)
                } finally {
                  storage.close()
                }
              } finally {
                provider.destroy()
              }
            })
          if (step === 'database' && databases.length === 1) return 'interrupted'
          if (step === 'service') return 'protected'
          return undefined
        },
      )
    try {
      const first = await run()
      expect(first).toMatchObject({ status: 'failed', step: 'database', issue: 'interrupted' })
      const vault = readFileSync(join(dir, 'master.dpapi'))
      expect(await run()).toMatchObject({
        reference: first.reference,
        status: 'failed',
        step: 'service',
        issue: 'protected',
      })
      expect(databases).toHaveLength(2)
      expect(databases[1]).toBe(databases[0])
      expect(readFileSync(join(dir, 'master.dpapi'))).toEqual(vault)
    } finally {
      wrapping.fill(0)
      rmSync(dir, { recursive: true, force: true, maxRetries: 4 })
    }
  },
  60000,
)

windows(
  'measures migrated databases with concurrent queued ledger work',
  async () => {
    for (const engine of ['SQLite', 'SQLCipher']) {
      const dir = mkdtempSync(join(tmpdir(), 'sigma-perf-'))
      const provider = engine === 'SQLCipher' ? cipherProvider(randomBytes(32)) : undefined
      const metrics: Record<string, number> = {}
      let start = performance.now()
      function elapsed(label: string) {
        const now = performance.now()
        metrics[label] = Number((now - start).toFixed(2))
        start = now
      }
      const store = openStorage(dir, binding, provider)
      try {
        elapsed('init')
        const sql = store.db.$client
        sql.exec(
          'CREATE TABLE ledger(id INTEGER PRIMARY KEY, party INTEGER,roll TEXT, amount_minor INTEGER);CREATE INDEX by_party ON ledger(party)',
        )
        const insert = sql.prepare('INSERT INTO ledger(party,roll,amount_minor) VALUES(?,?,?)')
        const write = (i: number) => insert.run(i % 500, 'ROLL-' + i, BigInt(i % 100000))
        sql.transaction(() => {
          for (let i = 0; i < 100000; i++) write(i)
        })()
        elapsed('bulk')
        const query = sql.prepare(
          'SELECT party,sum(amount_minor) FROM ledger WHERE id>=? GROUP BY party',
        )
        for (let i = 0; i < 20; i++) query.all(i * 1000)
        elapsed('ledger')
        const commit = sql.transaction(write)
        for (let i = 0; i < 200; i++) commit(i)
        elapsed('commits')
        const lookup = sql.prepare('SELECT sum(amount_minor) FROM ledger WHERE party=?')
        // Independent producers queue against the same exclusive service connection.
        await Promise.all(
          Array.from({ length: 8 }, async (_, client) => {
            for (let i = 0; i < 125; i++) {
              await Promise.resolve()
              if (client < 2) commit(i)
              else lookup.get(i)
            }
          }),
        )
        elapsed('mixed')
        expect(sql.prepare('select count(*) from ledger').pluck().get()).toBe(100450)
        console.log('SIGMA_MEASURE ' + engine + ' ' + JSON.stringify(metrics))
      } finally {
        store.close()
        provider?.destroy()
        rmSync(dir, { recursive: true, force: true, maxRetries: 4 })
      }
    }
  },
  180000,
)
