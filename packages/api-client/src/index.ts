import { authClient } from './auth'
export { AuthError } from './auth'
import { healthPath } from '@saree/api-contracts/path'
import { healthSchema } from '@saree/validation'
export function createClient(origin: string, request = fetch) {
  const base = new URL(origin)
  if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password)
    throw new TypeError('Invalid API origin')
  return {
    auth: authClient(base, request),
    async health() {
      const response = await request(new URL(healthPath, base).href)
      if (!response.ok) throw new Error('Health request failed ' + response.status)
      return healthSchema.parse(await response.json())
    },
  }
}

export * from './admin'
export * from './devices'

export { directoryCsv } from './csv'
