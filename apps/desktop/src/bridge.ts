import type { ActivationIssue, OwnerAction, OwnerResponse } from '@saree/api-contracts/devices'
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
> & {
  computer: string
  lab?: boolean
  offline: boolean
  expires: number | undefined
  checkedAt: number
}
export type Screen =
  | { page: 'activate'; error?: 'invalid' | 'denied' | ActivationIssue; recovery?: boolean }
  | { page: 'verified' | 'pending'; setup?: Summary | undefined; details: Details }
  | {
      page: 'unavailable'
      reference?: string | undefined
      error:
        | 'expired'
        | 'clock'
        | 'invalidLicense'
        | 'recoverable'
        | 'storage'
        | 'configuration'
        | 'restricted'
        | 'lab'
        | 'network'
        | 'service'
        | 'limited'
        | 'revoke'
        | 'protected'
        | 'grant'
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
import type { DesktopAction, UserScreen } from '@saree/api-contracts/devices'
import type { Appearance, AppearanceAction } from './appearance'
export interface DesktopBridge {
  appearance: (action: AppearanceAction) => Promise<Appearance>
  onAppearance: (fn: (value: Appearance | null) => void) => () => void
  user: (action: DesktopAction) => Promise<UserScreen>
  onUser: (listener: (screen: UserScreen) => void) => () => void
  owner(request: OwnerAction): Promise<OwnerStep>
  lanStatus(): Promise<LanStatus>
  connectLan(ip: string): Promise<void>
  onLan(listener: (value: LanStatus) => void): () => void
  version(): Promise<string>
  start(): Promise<Screen>
  activate(code: string): Promise<Screen>
  changeRegistration(): Promise<Screen>
  continueSetup(): Promise<Screen>
  onStatus(listener: (screen: Screen) => void): () => void
  onProgress(listener: (phase: Progress) => void): () => void
}
