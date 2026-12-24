import { generateAuthenticationOptions, generateRegistrationOptions } from '@simplewebauthn/server'
import { TOTP } from 'otpauth'
import { newSecret, protect, codes } from '../src/admin/mfa'
import { hashPassword, randomSecret, verifyPassword } from '@saree/db-postgres'
// Local-only runtime probe. No application bindings, production routes or persistent secrets.
export default {
  async fetch() {
    const key = btoa(randomSecret(16)),
      secret = newSecret(),
      password = randomSecret()
    const otp = new TOTP({ secret: await protect(key, await protect(key, secret), true) })
    const rpID = 'localhost'
    const a = await generateAuthenticationOptions({ rpID })
    const r = await generateRegistrationOptions({ rpID, rpName: 'Sigma ERP', userName: 'test' })
    const ok =
      (await verifyPassword(password, await hashPassword(password))) &&
      otp.validate({ token: new TOTP({ secret }).generate(), window: 1 }) !== null &&
      !!a.challenge &&
      !!r.challenge &&
      (await codes()).hashes.length === 10
    return new Response(ok ? 'ok' : 'failed', { status: ok ? 200 : 500 })
  },
}
