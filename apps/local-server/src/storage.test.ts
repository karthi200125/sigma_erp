import { it, expect } from 'vitest'
import { mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { openStorage } from './storage'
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
