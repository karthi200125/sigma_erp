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
> & { computer: string }
export type Screen =
  | { page: 'activate'; error?: 'invalid' | 'denied'; recovery?: boolean }
  | { page: 'verified' | 'pending'; details: Details }
  | {
      page: 'unavailable'
      error:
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
  onProgress(listener: (phase: Progress) => void): () => void
}
