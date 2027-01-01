import { safeStorage } from 'electron'
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import {
  desktopAction,
  devicePaths,
  sessionKeys,
  authAnswer,
  idleDuration,
  type UserScreen,
} from '@saree/api-contracts/devices'
import type { vault } from './vault'
import type { Screen } from '../bridge'

type Send = (body: unknown) => Promise<unknown>
export function companyUser(
  origin: string,
  file: string,
  store: ReturnType<typeof vault>,
  current: () => Screen | undefined,
  paired: () => boolean,
  lan: Send,
  local: Send | undefined,
  notify: (screen: UserScreen) => void,
) {
  let queue = Promise.resolve(),
    epoch = 0,
    active = 0,
    lastSent = 0,
    lastScreen = ''
  const clear = () => {
    active = lastSent = 0
    rmSync(file, { force: true })
  }
  const publish = (s: UserScreen) => {
    lastScreen = JSON.stringify(s)
    notify(s)
  }
  function lock() {
    epoch++
    clear()
    publish({ state: 'locked' })
  }
  async function execute(
    raw: unknown,
    version: number,
    backgroundActivity: boolean,
  ): Promise<UserScreen> {
    const input = desktopAction.parse(raw)
    if (input.action === 'activity' && !backgroundActivity) return { state: 'denied' }
    const screen = current()
    const reg = await store.load()
    if (version !== epoch) return { state: 'locked' }
    if (
      screen?.page !== 'pending' ||
      reg?.phase !== 'registered' ||
      reg.origin !== origin ||
      !reg.continued ||
      !reg.setup ||
      reg.setup.reference !== screen.setup?.reference
    )
      return { state: 'denied' }
    const { branchId, licenseId, mode, status, recovery } = reg.setup
    const ready = () => {
      const view = current()
      return (
        view?.page === 'pending' &&
        view.setup?.reference === reg.setup?.reference &&
        (!recovery || recovery.stage === 'completed') &&
        (mode === 'workstation' ? status === 'waiting' && paired() : status === 'complete')
      )
    }
    if (!ready()) return { state: 'unavailable' }
    const { deviceId, companyId, installationId } = reg
    const scope = { deviceId, companyId, installationId, branchId, licenseId }
    const context = JSON.stringify({ origin, ...scope })
    const now = Date.now()
    let keys
    if (input.action === 'login') clear()
    else if (existsSync(file)) {
      const saved = JSON.parse(safeStorage.decryptString(readFileSync(file)))
      if (saved.context !== context || !Number.isSafeInteger(saved.active)) {
        clear()
        return { state: 'expired' }
      }
      keys = sessionKeys.parse(saved.keys)
      active = Math.max(active, saved.active)
      if (now < active || now - active >= idleDuration || keys.expires <= now) {
        clear()
        return { state: 'locked' }
      }
    } else return { state: 'login' }
    const ending = ['lock', 'logout', 'switch'].includes(input.action)
    if (ending) clear()
    const body = { ...scope, command: { input, keys } }
    const request = async () => {
      if (mode === 'workstation') return lan(body)
      if (mode === 'server') return local?.(body)
      if (
        screen.details.offline ||
        (!origin.startsWith('https://') && !/^http:\/\/localhost:\d+$/.test(origin))
      )
        throw Error('Offline')
      const response = await fetch(origin + devicePaths.user, {
        method: 'POST',
        headers: { Authorization: 'Device ' + reg.credential, 'Content-Type': 'application/json' },
        redirect: 'error',
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(20000),
      })
      if (!response.ok) return { state: response.status === 403 ? 'denied' : 'unavailable' }
      return response.json()
    }
    if (ending) {
      await request().catch(() => undefined)
      return { state: input.action === 'lock' ? 'locked' : 'login' }
    }
    const result = authAnswer.parse(await request())
    if (version !== epoch || !ready()) return { state: 'locked' }
    if (result.state !== 'verified') {
      if (['expired', 'locked', 'denied', 'changed'].includes(result.state)) clear()
      return result
    }
    const { access, change } = result.principal
    if (
      access.companyId !== companyId ||
      access.branchId !== branchId ||
      result.keys.expires <= Date.now() ||
      result.keys.until <= Date.now()
    ) {
      clear()
      return { state: 'expired' }
    }
    if (input.action === 'login' || input.action === 'activity') active = Math.max(now, active)
    lastSent = now
    const tmp = file + '.' + randomUUID()
    writeFileSync(
      tmp,
      safeStorage.encryptString(JSON.stringify({ context, active, keys: result.keys })),
      { flag: 'wx', flush: true, mode: 0o600 },
    )
    renameSync(tmp, file)
    return change
      ? { state: 'change' }
      : { state: 'signedIn', profile: access, offline: result.offline, sync: result.sync }
  }
  function run(input: unknown, background = false) {
    const version = epoch
    const job = queue
      .then(() => execute(input, version, background))
      .catch((): UserScreen => ({ state: 'unavailable' }))
    queue = job.then((s) => {
      if (version !== epoch) return
      if (background && JSON.stringify(s) !== lastScreen) publish(s)
      if (!background) lastScreen = s.state === 'temporary' ? '' : JSON.stringify(s)
    })
    return job.then((answer): UserScreen => (version === epoch ? answer : { state: 'locked' }))
  }
  function tick(force = false) {
    if (!active) return
    const now = Date.now()
    if (now < active || now - active >= idleDuration) return lock()
    if (force || now - lastSent >= 60000) {
      const action = active > lastSent ? 'activity' : 'status'
      lastSent = now
      void run({ action }, true)
    }
  }
  return {
    run,
    lock,
    tick,
    activity: () => {
      if (active) {
        tick()
        if (active) active = Date.now()
      }
    },
  }
}
