import { z } from 'zod'
import { signedLicense, encode64, decode64, keyId } from './offline'

export const lanKey = z.base64().length(44)
export const lanClaims = z.strictObject({
  kid: keyId,
  scope: lanKey,
  peer: lanKey,
  role: z.enum(['SERVER', 'DESKTOP']),
  key: lanKey,
  issuedAt: z.int().positive(),
  expiresAt: z.int().positive(),
})
export const lanBytes = (payload: string) => new TextEncoder().encode('sigma.lan.v1.' + payload)
export async function lanDigest(...fields: string[]) {
  return encode64(
    new Uint8Array(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(fields))),
    ),
  )
}
export async function verifyTicket(
  value: unknown,
  keys: Record<string, string>,
  scope: string,
  role: 'SERVER' | 'DESKTOP',
  now: number,
) {
  const { payload, signature } = signedLicense.parse(value)
  const ticket = lanClaims.parse(JSON.parse(new TextDecoder().decode(decode64(payload))))
  if (
    !Object.hasOwn(keys, ticket.kid) ||
    !Number.isSafeInteger(now) ||
    ticket.scope !== scope ||
    ticket.role !== role ||
    now < ticket.issuedAt ||
    now >= ticket.expiresAt ||
    ticket.expiresAt - ticket.issuedAt > 604800000
  )
    throw Error('LAN_DENIED')
  const key = await crypto.subtle.importKey(
    'raw',
    decode64(keys[ticket.kid]!),
    { name: 'Ed25519' },
    false,
    ['verify'],
  )
  if (!(await crypto.subtle.verify('Ed25519', key, decode64(signature), lanBytes(payload))))
    throw Error('LAN_DENIED')
  return ticket
}
