import { it, expect } from 'vitest'
import { mkdtempSync, rmSync, existsSync, symlinkSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { openStorage, prepareRoot } from './storage'
it('rejects redirected parents before creating any descendants', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sigma-path-'))
  try {
    const target = join(dir, 'target')
    mkdirSync(target)
    symlinkSync(target, join(dir, 'redirect'), 'junction')
    expect(() => prepareRoot(join(dir, 'redirect', 'child'))).toThrow('UNSAFE_PATH')
    expect(existsSync(join(target, 'child'))).toBe(false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
it('opens native SQLite and file storage under Node', () => {
  const dir = mkdtempSync(join(tmpdir(), 'saree-'))
  try {
    const storage = openStorage(dir)
    try {
      expect(existsSync(storage.files)).toBe(true)
      expect(storage.db.$client.pragma('foreign_keys', { simple: true })).toBe(1)
      expect(storage.db.$client.pragma('journal_mode', { simple: true })).toBe('wal')
      expect(sharp.versions.vips).toBeTruthy()
    } finally {
      storage.close()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
