import { Secret, TOTP } from 'otpauth'
import { digest, randomSecret, factors } from '@saree/db-postgres'
import { eq } from 'drizzle-orm'
import type { Tx } from './core'
import {
  verifyAuthenticationResponse,
  type AuthenticationResponseJSON,
} from '@simplewebauthn/server'
import { isoBase64URL } from '@simplewebauthn/server/helpers'
export const newSecret = () => new Secret({ size: 20 }).base32
const bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
export async function protect(key: string, value: string, open = false) {
  const k = await crypto.subtle.importKey('raw', bytes(key), 'AES-GCM', false, [
    'encrypt',
    'decrypt',
  ])
  if (open) {
    const data = bytes(value)
    return new TextDecoder().decode(
      await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(0, 12) }, k, data.slice(12)),
    )
  }
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    k,
    new TextEncoder().encode(value),
  )
  return btoa(String.fromCharCode(...iv, ...new Uint8Array(encrypted)))
}
export async function codes() {
  const raw = Array.from({ length: 10 }, () => randomSecret(16))
  return { raw, hashes: await Promise.all(raw.map(digest)) }
}
export async function checkFactor(
  db: Tx,
  userId: string,
  key: string,
  origin: string,
  input: { code?: string | undefined; response?: unknown },
  challenge?: string,
  pending?: string | null,
) {
  const [f] = await db.select().from(factors).where(eq(factors.userId, userId)).for('update')
  if (!!pending === !!f) return
  const save = (data: Partial<typeof factors.$inferInsert>) =>
    db.update(factors).set(data).where(eq(factors.userId, userId))
  if (f?.keyId && f.publicKey && input.response && challenge) {
    const verified = await verifyAuthenticationResponse({
      response: input.response as AuthenticationResponseJSON,
      expectedChallenge: challenge,
      expectedOrigin: origin,
      expectedRPID: new URL(origin).hostname,
      requireUserVerification: true,
      credential: {
        id: f.keyId,
        publicKey: isoBase64URL.toBuffer(f.publicKey),
        counter: f.counter,
      },
    }).catch(() => null)
    if (!verified?.verified || (input.response as AuthenticationResponseJSON).id !== f.keyId) return
    await save({ counter: verified.authenticationInfo.newCounter })
    return { method: 'passkey' }
  }
  if (!input.code) return
  if (f && input.code.length === 32) {
    const hash = await digest(input.code)
    if (!f.recovery.includes(hash)) return
    await save({ recovery: f.recovery.filter((v) => v !== hash) })
    return { method: 'recovery' }
  }
  const secret = pending ?? f!.secret
  const otp = new TOTP({ secret: await protect(key, secret, true) })
  const timestamp = Date.now()
  const delta = otp.validate({ token: input.code, timestamp, window: 1 })
  if (delta === null) return
  const lastStep = Math.floor(timestamp / 30000) + delta
  if (f) {
    if (lastStep <= f.lastStep) return
    await save({ lastStep })
    return { method: 'totp' }
  }
  const recovery = await codes()
  await db.insert(factors).values({ userId, secret, lastStep, recovery: recovery.hashes })
  return { method: 'enroll', codes: recovery.raw }
}
