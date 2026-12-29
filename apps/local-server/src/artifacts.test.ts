import { mkdtempSync, rmSync, readFileSync, writeFileSync, renameSync, linkSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomBytes, randomUUID, createHash } from 'node:crypto'
import { it, expect } from 'vitest'
import { saveArtifact, seal, unseal } from './artifacts'
import { provision, withMaster, type Protector } from './provision'
import { cipherProvider } from './cipher'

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
it('protects files across interrupted writes, tampering, substitution and retries', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sigma-doc-'))
  try {
    const key = randomBytes(32)
    const plain = Buffer.from('Fabric order ' + id())
    for (const purpose of ['document', 'attachment', 'backup'] as const) {
      const file = join(dir, purpose)
      writeFileSync(file + '.incomplete', Buffer.from('interrupted'))
      saveArtifact(file, key, purpose, 'order', plain)
      const sealed = readFileSync(file)
      expect(sealed.includes(plain)).toBe(false)
      expect(unseal(key, purpose, 'order', sealed)).toEqual(plain)
      expect(() => saveArtifact(file, key, purpose, 'order', Buffer.from('duplicate'))).toThrow()
      expect(readFileSync(file)).toEqual(sealed)
      expect(seal(key, purpose, 'order', plain).equals(sealed)).toBe(false)
      expect(() => unseal(key, purpose, 'other', sealed)).toThrow()
      expect(() => unseal(randomBytes(32), purpose, 'order', sealed)).toThrow()
      expect(() =>
        unseal(key, purpose === 'document' ? 'backup' : 'document', 'order', sealed),
      ).toThrow()
      for (const offset of [0, 10, 24, 34, sealed.length - 1]) {
        const changed = Buffer.from(sealed)
        changed[offset] = changed[offset]! ^ 1
        expect(() => unseal(key, purpose, 'order', changed)).toThrow()
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
it('resumes with the original key and refuses missing, corrupt or foreign vaults', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sigma-key-'))
  try {
    const wrapping = randomBytes(32)
    const protect: Protector = (op, b) =>
      op === 'seal' ? seal(wrapping, 'backup', 'test', b) : unseal(wrapping, 'backup', 'test', b)
    const fingerprint = (b: Buffer) => createHash('sha256').update(b).digest('hex')
    const attempt = () => withMaster(dir, binding, protect, fingerprint)
    expect(() => provision(dir, binding, 'customer')).toThrow('RECOVERY_REQUIRED')
    expect(() => cipherProvider(randomBytes(32), dir)).toThrow()
    expect(() =>
      withMaster(dir, binding, protect, () => {
        throw Error('interrupt')
      }),
    ).toThrow('interrupt')
    const original = attempt()
    expect(attempt() === original).toBe(true)
    for (const field of ['companyId', 'branchId', 'deviceId', 'licenseId', 'installationId'])
      expect(() => withMaster(dir, { ...binding, [field]: id() }, protect, fingerprint)).toThrow(
        'KEY_BINDING',
      )
    const vault = join(dir, 'master.dpapi')
    const old = readFileSync(vault)
    const pending = vault + '.' + id() + '.pending'
    renameSync(vault, pending)
    expect(attempt() === original).toBe(true)
    linkSync(vault, pending)
    expect(attempt() === original).toBe(true)
    expect(() =>
      withMaster(
        dir,
        binding,
        () => {
          throw Error('DENIED')
        },
        fingerprint,
      ),
    ).toThrow('DENIED')
    expect(readFileSync(vault)).toEqual(old)
    writeFileSync(vault, Buffer.from('corrupt'))
    expect(attempt).toThrow()
    expect(readFileSync(vault, 'utf8')).toBe('corrupt')
    rmSync(vault)
    writeFileSync(join(dir, 'branch.sqlite'), Buffer.from('preserved'))
    expect(attempt).toThrow('RECOVERY_REQUIRED')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
