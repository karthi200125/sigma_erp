import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto'
import { writeFileSync, linkSync, unlinkSync } from 'node:fs'
import { derive } from './cipher'

type Purpose = 'document' | 'attachment' | 'backup' | 'provisioning'
const version = Buffer.from('SGM1')
function aad(purpose: Purpose, identity: string) {
  if (!identity) throw Error('ARTIFACT_ID_REQUIRED')
  return Buffer.from(JSON.stringify([version.toString(), purpose, identity]))
}
export function seal(master: Buffer, purpose: Purpose, identity: string, data: Buffer) {
  const salt = randomBytes(16),
    nonce = randomBytes(12)
  const key = derive(master, purpose, salt)
  try {
    const cipher = createCipheriv('aes-256-gcm', key, nonce)
    cipher.setAAD(aad(purpose, identity))
    return Buffer.concat([
      version,
      salt,
      nonce,
      cipher.update(data),
      cipher.final(),
      cipher.getAuthTag(),
    ])
  } finally {
    key.fill(0)
  }
}
export function unseal(master: Buffer, purpose: Purpose, identity: string, blob: Buffer) {
  if (blob.length < 48 || !blob.subarray(0, 4).equals(version)) throw Error('ARTIFACT_INVALID')
  const key = derive(master, purpose, blob.subarray(4, 20))
  let plain: Buffer | undefined
  try {
    const cipher = createDecipheriv('aes-256-gcm', key, blob.subarray(20, 32), {
      authTagLength: 16,
    })
    cipher.setAAD(aad(purpose, identity))
    cipher.setAuthTag(blob.subarray(-16))
    plain = cipher.update(blob.subarray(32, -16))
    cipher.final()
    return plain
  } catch {
    plain?.fill(0)
    throw Error('ARTIFACT_INVALID')
  } finally {
    key.fill(0)
  }
}
// Internal paths only. Publish immutable revisions without replacing a prior file.
export function publish(file: string, encrypted: Buffer) {
  const pending = file + '.' + randomUUID() + '.pending'
  writeFileSync(pending, encrypted, { flag: 'wx', mode: 0o600, flush: true })
  try {
    linkSync(pending, file)
  } finally {
    unlinkSync(pending)
  }
}
export function saveArtifact(
  file: string,
  master: Buffer,
  purpose: Purpose,
  identity: string,
  data: Buffer,
) {
  publish(file, seal(master, purpose, identity, data))
}
