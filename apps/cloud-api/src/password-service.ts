import type { PasswordDerivation } from '@saree/db-postgres'
import type { Bindings } from './resources'

type ServiceFailure = 'password_binding' | 'password_service' | 'password_timeout'
export class PasswordServiceError extends Error {
  readonly reason: ServiceFailure
  constructor(reason: ServiceFailure) {
    super(reason)
    this.reason = reason
  }
}
const encoder = new TextEncoder()
export function passwordDerivation(
  env: Bindings,
  send = (url: string, init: RequestInit) => fetch(url, init),
): PasswordDerivation | undefined {
  const origin = env?.PASSWORD_SERVICE_ORIGIN
  const secret = env?.PASSWORD_SERVICE_KEY
  if (origin === undefined && secret === undefined) return undefined
  return async (password, salt) => {
    if (
      !origin ||
      !/^https:\/\/[a-z0-9-]+\.onrender\.com$/.test(origin) ||
      !secret ||
      !/^[A-Za-z0-9+/]{43}=$/.test(secret) ||
      btoa(atob(secret)) !== secret
    )
      throw new PasswordServiceError('password_binding')
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 15000)
    try {
      const key = await crypto.subtle.importKey(
        'raw',
        Uint8Array.from(atob(secret), (c) => c.charCodeAt(0)),
        'AES-GCM',
        false,
        ['encrypt', 'decrypt'],
      )
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const payload = encoder.encode(JSON.stringify({ password, salt, time: Date.now() }))
      const ciphertext = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: encoder.encode('sigma.derive.v1') },
        key,
        payload,
      )
      const body = new Uint8Array(12 + ciphertext.byteLength)
      body.set(iv)
      body.set(new Uint8Array(ciphertext), 12)
      const response = await send(origin + '/derive', {
        method: 'POST',
        redirect: 'manual',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' },
        body,
      })
      if (
        response.status !== 200 ||
        response.headers.get('Content-Type') !== 'application/octet-stream'
      )
        throw new Error()
      const result = new Uint8Array(await response.arrayBuffer())
      if (result.length !== 60) throw new Error()
      return await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: result.subarray(0, 12), additionalData: iv },
        key,
        result.subarray(12),
      )
    } catch {
      throw new PasswordServiceError(
        controller.signal.aborted ? 'password_timeout' : 'password_service',
      )
    } finally {
      clearTimeout(timeout)
    }
  }
}
