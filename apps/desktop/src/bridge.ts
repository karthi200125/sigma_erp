import type { OwnerAction, OwnerResponse } from '@saree/api-contracts/devices'
import type { DesktopWorkspace } from '@saree/api-client'

import type { Summary } from './setup'
export type Progress = Summary | 'checking' | 'registering' | 'saving' | 'workspace'
export type Details = Pick<
  DesktopWorkspace,
  | 'company'
  | 'companyCode'
  | 'branch'
  | 'plan'
  | 'subscription'
  | 'ends'
  | 'kind'
  | 'deploymentMode'
  | 'readOnly'
> & { computer: string; offline: boolean; expires: number | undefined; checkedAt: number }
export type Screen =
  | { page: 'activate'; error?: 'invalid' | 'denied'; recovery?: boolean }
  | { page: 'verified' | 'pending'; setup?: Summary | undefined; details: Details }
  | {
      page: 'unavailable'
      error:
        | 'expired'
        | 'clock'
        | 'invalidLicense'
        | 'recoverable'
        | 'storage'
        | 'configuration'
        | 'restricted'
        | 'network'
        | 'service'
        | 'limited'
        | 'busy'
    }
export type LanStatus =
  | {
      phase:
        | 'waiting'
        | 'searching'
        | 'connecting'
        | 'invalid'
        | 'multiple'
        | 'unavailable'
        | 'lost'
        | 'denied'
    }
  | { phase: 'connected'; revision: number }
export type OwnerStep =
  OwnerResponse | { state: 'offline' | 'restricted' | 'limited' | 'unavailable' }
export interface DesktopBridge {
  owner(request: OwnerAction): Promise<OwnerStep>
  lanStatus(): Promise<LanStatus>
  connectLan(ip: string): Promise<void>
  onLan(listener: (value: LanStatus) => void): () => void
  version(): Promise<string>
  start(): Promise<Screen>
  activate(code: string): Promise<Screen>
  continueSetup(): Promise<Screen>
  onStatus(listener: (screen: Screen) => void): () => void
  onProgress(listener: (phase: Progress) => void): () => void
}
