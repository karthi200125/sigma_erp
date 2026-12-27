import type { DesktopWorkspace } from '@saree/api-client'

export type Progress = 'checking' | 'registering' | 'saving' | 'workspace'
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
  | { page: 'verified' | 'pending'; details: Details }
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
export interface DesktopBridge {
  version(): Promise<string>
  start(): Promise<Screen>
  activate(code: string): Promise<Screen>
  continueSetup(): Promise<Screen>
  onStatus(listener: (screen: Screen) => void): () => void
  onProgress(listener: (phase: Progress) => void): () => void
}
