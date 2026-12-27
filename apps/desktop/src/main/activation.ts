import { randomBytes, randomUUID } from 'node:crypto'
import { hostname } from 'node:os'
import { deviceClient, DeviceError } from '@saree/api-client'
import type { Progress, Screen } from '../bridge'
import type { vault, Registration } from './vault'

type Action = { op: 'start' | 'continue' } | { op: 'activate'; code: unknown }
export function activation(
  origin: string,
  store: ReturnType<typeof vault>,
  progress: (phase: Progress) => void,
  packaged: boolean,
) {
  let busy = false
  return async (action: Action): Promise<Screen> => {
    if (busy) return { page: 'unavailable', error: 'busy' }
    busy = true
    try {
      progress('checking')
      let api: ReturnType<typeof deviceClient>
      try {
        if (packaged && !origin.startsWith('https://')) throw new Error()
        api = deviceClient(origin)
      } catch {
        return { page: 'unavailable', error: 'configuration' }
      }
      const saved = await store.load()
      if (saved && saved.origin !== origin) return { page: 'unavailable', error: 'configuration' }
      const identity = {
        version: 1 as const,
        origin,
        installationId: saved?.installationId ?? randomUUID(),
      }
      let state: Registration = saved ?? { ...identity, phase: 'new' }
      if (state.phase === 'new') {
        if (action.op !== 'activate') return { page: 'activate' }
        if (
          typeof action.code !== 'string' ||
          action.code.length > 128 ||
          !/^[a-f0-9]{64}$/i.test(action.code.trim())
        )
          return { page: 'activate', error: 'invalid' }
        state = {
          ...identity,
          phase: 'redeeming',
          code: action.code.trim().toLowerCase(),
          retrySecret: randomBytes(32).toString('hex'),
        }
        // Persist the exact retry inputs before the first network write.
        await store.save(state)
      }
      if (state.phase === 'redeeming') {
        progress('registering')
        let result
        try {
          result = await api.activate({
            code: state.code,
            installationId: state.installationId,
            retrySecret: state.retrySecret,
          })
        } catch (e) {
          if (e instanceof DeviceError && e.message === 'denied') {
            await store.save({ ...identity, phase: 'new' })
            return { page: 'activate', error: 'denied' }
          }
          throw e
        }
        progress('saving')
        state = {
          ...identity,
          phase: 'registered',
          credential: result.credential,
          deviceId: result.workspace.deviceId,
          companyId: result.workspace.companyId,
          continued: false,
        }
        await store.save(state)
      }
      progress('workspace')
      const data = await api.workspace(state.credential)
      if (data.companyId !== state.companyId || data.deviceId !== state.deviceId)
        return { page: 'unavailable', error: 'restricted' }
      if (action.op === 'continue' && !state.continued) {
        state = { ...state, continued: true }
        await store.save(state)
      }
      // Allowlist every display field. No token, retry data or internal IDs cross IPC.
      const {
        company,
        companyCode,
        branch,
        kind,
        plan,
        subscription,
        ends,
        deploymentMode,
        readOnly,
      } = data
      return {
        page: state.continued ? 'pending' : 'verified',
        details: {
          company,
          companyCode,
          branch,
          kind,
          plan,
          subscription,
          ends,
          deploymentMode,
          readOnly,
          computer: hostname(),
        },
      }
    } catch (error) {
      if (error instanceof DeviceError) {
        const reason = error.message
        return {
          page: 'unavailable',
          error:
            reason === 'network' || reason === 'limited' || reason === 'restricted'
              ? reason
              : 'service',
        }
      }
      return { page: 'unavailable', error: 'storage' }
    } finally {
      busy = false
    }
  }
}
