import {
  ownerRequest,
  ownerResponse,
  activateRequest,
  activationResult,
  devicePaths,
  desktopWorkspaceResult,
} from '@saree/api-contracts/devices'
export {
  verifyLicense,
  offlineBinding,
  verificationKeys,
  warningMs,
  desktopWorkspaceResult,
  signedLicense,
  type OfflineBinding,
  type SignedLicense,
  type Grant,
} from '@saree/api-contracts/devices'
export type { DesktopWorkspace } from '@saree/api-contracts/devices'

export class DeviceError extends Error {
  constructor(
    reason:
      'denied' | 'recoverable' | 'restricted' | 'temporary' | 'limited' | 'network' | 'service',
  ) {
    super(reason)
  }
}

export function deviceClient(origin: string, request = fetch) {
  const base = new URL(origin)
  if (
    base.origin !== origin ||
    (base.protocol !== 'https:' &&
      !(base.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)))
  )
    throw new TypeError('Invalid device service origin')
  async function post<T>(
    path: string,
    schema: { parse: (data: unknown) => T },
    body: unknown,
    credential?: string,
  ) {
    let res: Response
    try {
      res = await request(origin + path, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(credential ? { Authorization: 'Device ' + credential } : {}),
        },
        redirect: 'error',
        credentials: 'omit',
        cache: 'no-store',
        signal: AbortSignal.timeout(30000),
        body: JSON.stringify(body),
      })
    } catch {
      throw new DeviceError('network')
    }
    const data = await res.json().catch(() => null)
    if (credential && res.status === 401 && data?.code === 'RECOVERY_AVAILABLE')
      throw new DeviceError('recoverable')
    if (!credential && res.status === 409 && data?.code === 'ACTIVATION_PENDING')
      throw new DeviceError('restricted')
    if (res.status === 429) throw new DeviceError('limited')
    if (res.status === 401 && data?.code === (credential ? 'UNAUTHENTICATED' : 'ACTIVATION_DENIED'))
      throw new DeviceError(credential ? 'restricted' : 'denied')
    if ([500, 502, 503, 504].includes(res.status)) throw new DeviceError('temporary')
    if (res.status === 401 || res.status === 403) throw new DeviceError('restricted')
    if (!res.ok) throw new DeviceError('service')
    try {
      return schema.parse(data)
    } catch {
      throw new DeviceError('service')
    }
  }
  return {
    owner(credential: string, input: unknown) {
      return post(devicePaths.owner, ownerResponse, ownerRequest.parse(input), credential)
    },
    activate(input: {
      code: string
      installationId: string
      retrySecret: string
      recovery?: { deviceId: string; companyId: string }
    }) {
      return post(
        devicePaths.activate,
        activationResult,
        activateRequest.parse({ ...input, kind: 'COMPUTER' }),
      )
    },
    workspace(
      credential: string,
      identity?: {
        installationId: string
        companyId: string
        deviceId: string
        offlineVersion?: 1
        lanKey?: string
      },
    ) {
      return post(
        devicePaths.workspace,
        desktopWorkspaceResult,
        { client: 'desktop', ...identity },
        credential,
      )
    },
  }
}
