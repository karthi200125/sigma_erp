import { deviceClient, DeviceError } from '@saree/api-client'
import { ownerAction } from '@saree/api-contracts/devices'
import type { Screen, OwnerStep, LanStatus } from '../bridge'
import type { vault } from './vault'

export function ownerSetup(
  origin: string,
  store: Pick<ReturnType<typeof vault>, 'load'>,
  packaged: boolean,
  current: () => Screen | undefined,
  lan: () => LanStatus,
) {
  let busy = false
  return async (input: unknown): Promise<OwnerStep> => {
    if (busy) return { state: 'unavailable' }
    busy = true
    try {
      const request = ownerAction.safeParse(input)
      const screen = current()
      if (
        !request.success ||
        screen?.page !== 'pending' ||
        screen.details.readOnly ||
        (packaged && !origin.startsWith('https://'))
      )
        return { state: 'restricted' }
      if (screen.details.offline) return { state: 'offline' }
      const reg = await store.load()
      if (
        reg?.phase !== 'registered' ||
        reg.origin !== origin ||
        !reg.continued ||
        !reg.setup ||
        reg.setup.reference !== screen.setup?.reference
      )
        return { state: 'restricted' }
      const { branchId, licenseId, mode, status, recovery } = reg.setup
      const ready = () =>
        current() === screen &&
        screen.setup?.status === status &&
        (!recovery || recovery.stage === 'completed') &&
        (mode === 'workstation'
          ? status === 'waiting' && lan().phase === 'connected'
          : status === 'complete')
      if (!ready()) return { state: 'preparing' }
      const { installationId, companyId, deviceId } = reg
      const result = await deviceClient(origin).owner(reg.credential, {
        client: 'desktop',
        installationId,
        companyId,
        deviceId,
        branchId,
        licenseId,
        request: request.data,
      })
      return ready() ? result : { state: 'unavailable' }
    } catch (error) {
      if (error instanceof DeviceError) {
        if (error.message === 'restricted') return { state: 'restricted' }
        if (error.message === 'limited') return { state: 'limited' }
        if (error.message === 'network') return { state: 'offline' }
      }
      return { state: 'unavailable' }
    } finally {
      busy = false
    }
  }
}
