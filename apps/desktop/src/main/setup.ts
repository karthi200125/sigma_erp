import { randomBytes } from 'node:crypto'
import type { DesktopWorkspace } from '@saree/api-contracts/devices'
import { steps, summary, type Checkpoint, type Issue, type Operation, type Summary } from '../setup'
import { preflight } from './preflight'

type RunStep = (step: Operation) => Promise<Issue | undefined>
// Fail closed until the encrypted installer and independent recovery are qualified.
const installed: RunStep = async (step) => (step === 'check' ? preflight() : 'protected')
export async function configure(
  data: DesktopWorkspace,
  prior: Checkpoint | undefined,
  persist: (state: Checkpoint) => Promise<void>,
  progress: (s: Summary) => void,
  run: RunStep = installed,
) {
  const { branchId, licenseId } = data
  const mode =
    data.kind === 'SERVER' ? 'server' : data.deploymentMode === 'LOCAL' ? 'workstation' : 'cloud'
  const reference = prior?.reference ?? randomBytes(6).toString('hex').toUpperCase()
  const base = { branchId, licenseId, reference, mode } as const
  async function save(step: Operation, status: Checkpoint['status'], issue?: Issue) {
    const state = { ...base, step, status, issue }
    await persist(state)
    progress(summary(state))
    return state
  }
  if (
    prior &&
    (prior.branchId !== branchId || prior.licenseId !== licenseId || prior.mode !== mode)
  )
    return { ...prior, status: 'repair' as const, issue: 'existing' as const }
  if (
    data.readOnly ||
    (mode === 'server' && (data.deploymentMode !== 'LOCAL' || data.serverId !== data.deviceId))
  )
    return save('check', 'restricted', 'restricted')
  if (mode === 'server') {
    // Retry probes every effect. A persisted step alone never proves readiness.
    for (const step of steps) {
      if (step === 'workspace') break
      await save(step, 'running')
      let error: Issue | undefined
      try {
        error = await run(step)
      } catch {
        error = 'failed'
      }
      if (error)
        return save(
          step,
          error === 'existing' ? 'repair' : error === 'restricted' ? 'restricted' : 'failed',
          error,
        )
    }
  }
  await save('workspace', 'running')
  return save('workspace', mode === 'workstation' ? 'waiting' : 'complete')
}
