import { randomBytes, randomUUID } from 'node:crypto'
import type { Workstation } from './lan'
import { incomplete } from './release'
import { configure } from './setup'
import { summary } from '../setup'
import { hostname } from 'node:os'
import { LicenseError, type Cache } from './offline'
import { deviceClient, DeviceError, type DesktopWorkspace } from '@saree/api-client'
import type { Progress, Screen } from '../bridge'
import type { vault, Registration } from './vault'

type Action = { op: 'start' | 'continue' | 'change' } | { op: 'activate'; code: unknown }
export function activation(
  origin: string,
  store: ReturnType<typeof vault>,
  progress: (phase: Progress) => void,
  packaged: boolean,
  cache?: Cache,
  controlled?: (
    workspace: DesktopWorkspace,
    installationId: string,
    credential: string,
  ) => Parameters<typeof configure>[4],
  lan?: Workstation,
  release?: { clear: (id: string) => Promise<boolean>; forget: (id: string) => Promise<void> },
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
      if (action.op === 'change') {
        if (state.phase !== 'registered' || !release || !incomplete(state))
          return { page: 'unavailable', error: 'protected' }
        const { companyId, deviceId, installationId } = state
        try {
          if (!(await release.clear(installationId)))
            return { page: 'unavailable', error: 'protected' }
          const result = await api.release({ companyId, deviceId, installationId })
          if (result.state !== 'released')
            return { page: 'unavailable', error: result.state, reference: state.setup?.reference }
          if (!(await release.clear(installationId)))
            return { page: 'unavailable', error: 'protected' }
          await release.forget(installationId)
          await store.save({ ...identity, phase: 'new', releaseId: result.releaseId })
          return { page: 'activate' }
        } catch (error) {
          if (error instanceof DeviceError) throw error
          return { page: 'unavailable', error: 'protected' }
        }
      }
      if ((state.phase === 'new' || state.phase === 'redeeming') && state.releaseId) {
        try {
          if (!release || !(await release.clear(state.installationId)))
            return { page: 'unavailable', error: 'protected' }
        } catch {
          return { page: 'unavailable', error: 'protected' }
        }
      }
      async function workspace(reg: Extract<Registration, { phase: 'registered' }>) {
        const { installationId, companyId, deviceId } = reg
        try {
          return await api.workspace(reg.credential, {
            installationId,
            companyId,
            deviceId,
            ...(cache?.configured
              ? { offlineVersion: 1 as const, ...(lan ? { lanKey: lan.key(installationId) } : {}) }
              : {}),
          })
        } catch (error) {
          if (!(
            error instanceof DeviceError &&
            ['temporary', 'network', 'limited'].includes(error.message)
          ))
            await cache?.invalidate()
          throw error
        }
      }
      let previous: Extract<Registration, { phase: 'redeeming' }>['previous']
      if (state.phase === 'registered' && action.op === 'activate') {
        // Never trust the renderer's choice of screen as recovery authorization.
        try {
          await workspace(state)
          return { page: 'unavailable', error: 'restricted' }
        } catch (error) {
          if (!(error instanceof DeviceError && error.message === 'recoverable')) throw error
        }
        const { credential, companyId, deviceId, continued, setup } = state
        previous = { credential, companyId, deviceId, continued, setup }
      }
      if (state.phase === 'new' || previous) {
        if (action.op !== 'activate') return { page: 'activate' }
        if (
          typeof action.code !== 'string' ||
          action.code.length > 128 ||
          !/^[a-f0-9]{64}$/i.test(action.code.trim())
        )
          return { page: 'activate', error: 'invalid', ...(previous ? { recovery: true } : {}) }
        state = {
          ...identity,
          phase: 'redeeming',
          ...(state.phase === 'new' && state.releaseId ? { releaseId: state.releaseId } : {}),
          previous,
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
            ...(state.releaseId ? { releaseId: state.releaseId } : {}),
            installationId: state.installationId,
            retrySecret: state.retrySecret,
            ...(state.previous
              ? {
                  recovery: {
                    companyId: state.previous.companyId,
                    deviceId: state.previous.deviceId,
                  },
                }
              : {}),
          })
        } catch (e) {
          if (e instanceof DeviceError && e.message === 'denied') {
            if (state.previous) {
              await store.save({ ...identity, phase: 'registered', ...state.previous })
              return { page: 'activate', error: e.issue ?? 'denied', recovery: true }
            }
            await store.save({
              ...identity,
              phase: 'new',
              ...(state.releaseId ? { releaseId: state.releaseId } : {}),
            })
            return { page: 'activate', error: e.issue ?? 'denied' }
          }
          throw e
        }
        if (
          state.previous &&
          (state.previous.companyId !== result.workspace.companyId ||
            state.previous.deviceId === result.workspace.deviceId)
        )
          return { page: 'unavailable', error: 'restricted' }
        await cache?.invalidate()
        progress('saving')
        state = {
          ...identity,
          phase: 'registered',
          credential: result.credential,
          deviceId: result.workspace.deviceId,
          companyId: result.workspace.companyId,
          continued: state.previous?.continued ?? false,
        }
        await store.save(state)
      }
      progress('workspace')
      let data: DesktopWorkspace
      let offline = false,
        expires: number | undefined,
        checkedAt = Date.now()
      try {
        data = await workspace(state)
        if (data.companyId !== state.companyId || data.deviceId !== state.deviceId) {
          await cache?.invalidate()
          return { page: 'unavailable', error: 'restricted' }
        }
        expires = await cache?.accept(data, state)
        checkedAt = data.serverTime ?? Date.now()
      } catch (error) {
        if (!(error instanceof DeviceError && ['network', 'temporary'].includes(error.message)))
          throw error
        const cached = await cache?.load(state)
        if (!cached) throw error
        data = cached.workspace
        expires = cached.expires
        checkedAt = cached.now
        offline = true
      }
      const registration = state
      let setup = registration.setup
      if (
        setup &&
        (setup.branchId !== data.branchId ||
          setup.licenseId !== data.licenseId ||
          setup.mode !==
            (data.kind === 'SERVER'
              ? 'server'
              : data.deploymentMode === 'LOCAL'
                ? 'workstation'
                : 'cloud'))
      )
        return { page: 'unavailable', error: 'restricted' }
      const serverResume = data.kind === 'SERVER' && setup?.status === 'complete'
      const interrupted =
        !packaged &&
        controlled &&
        data.kind === 'SERVER' &&
        !setup?.recovery &&
        (setup?.status === 'running' ||
          (setup?.status === 'failed' && setup.issue === 'interrupted'))
      if (serverResume && ((offline && (!controlled || packaged)) || data.readOnly))
        return { page: 'unavailable', error: 'restricted' }
      if ((action.op === 'continue' || serverResume || interrupted) && !offline && !data.readOnly) {
        const installer = !packaged && data.kind === 'SERVER' ? controlled : undefined
        if (
          installer &&
          (!expires ||
            expires <= checkedAt ||
            !data.entitlements.offline ||
            data.serverId !== data.deviceId ||
            data.deploymentMode !== 'LOCAL')
        )
          return { page: 'unavailable', error: 'restricted' }
        setup = await configure(
          data,
          setup,
          async (checkpoint) => {
            await store.save({ ...registration, continued: true, setup: checkpoint })
          },
          progress,
          installer?.(data, registration.installationId, registration.credential),
        )
      }
      if (setup?.mode === 'workstation' && lan)
        await lan.accept(data, registration.installationId, checkedAt)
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
        page: setup || state.continued ? 'pending' : 'verified',
        setup: setup ? summary(setup) : undefined,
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
          offline,
          expires,
          checkedAt,
        },
      }
    } catch (error) {
      if (error instanceof LicenseError) return { page: 'unavailable', error: error.reason }
      if (error instanceof DeviceError) {
        const reason = error.message
        return {
          ...(error.reference ? { reference: error.reference } : {}),
          page: 'unavailable',
          error:
            reason === 'recoverable' ||
            reason === 'network' ||
            reason === 'limited' ||
            reason === 'restricted'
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
