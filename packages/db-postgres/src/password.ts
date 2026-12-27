const encoder = new TextEncoder()
function hex(bytes: Uint8Array) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}
export function randomSecret(size = 32) {
  return hex(crypto.getRandomValues(new Uint8Array(size)))
}
export async function digest(value: string) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))))
}
export type PasswordDerivation = (password: string, salt: string) => Promise<ArrayBuffer>
const nativeDerivation: PasswordDerivation = async (password, salt) => {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ])
  return crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: encoder.encode(salt), iterations: 600000, hash: 'SHA-256' },
    key,
    256,
  )
}
export async function hashPassword(
  password: string,
  salt = randomSecret(16),
  derive = nativeDerivation,
) {
  const bits = await derive(password, salt)
  if (bits.byteLength !== 32) throw new Error('Invalid password derivation')
  return ['pbkdf2-sha256', '600000', salt, hex(new Uint8Array(bits))].join('$')
}
export async function verifyPassword(
  password: string,
  stored: string | null,
  derive = nativeDerivation,
) {
  const valid = stored?.match(/^pbkdf2-sha256\$600000\$([a-f0-9]{32})\$[a-f0-9]{64}$/)
  const computed = await hashPassword(password, valid?.[1] ?? randomSecret(16), derive)
  if (!valid || !stored) return false
  let diff = 0
  for (let i = 0; i < computed.length; i++) diff |= computed.charCodeAt(i) ^ stored.charCodeAt(i)
  return diff === 0
}
