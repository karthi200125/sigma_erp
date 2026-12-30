import { recoveryProgress } from '@saree/api-contracts/recovery'
import { z } from 'zod'

export const operations = {
  check: 'Check computer and existing company data',
  storage: 'Prepare secure local storage',
  database: 'Verify database and branch identity',
  service: 'Start the Main Server service',
  authorize: 'Verify service authorization',
  connect: 'Check local connectivity',
  report: 'Confirm readiness with Sigma ERP',
  workspace: 'Save workspace configuration',
}
export const issues = {
  unsupported: 'Use a supported 64-bit Windows computer.',
  space: 'Free space on the system drive and retry.',
  permissions: 'Ask a Windows administrator to check installation permissions.',
  existing:
    'A previous installation or recovery folder needs a review. Keep all existing files and contact support.',
  port: 'The local service port is in use. Ask an administrator to check the existing service.',
  protected:
    'Main Server setup requires an authorized installer. Keep this registration and all existing files. Customer setup is locked pending verified cloud recovery.',
  restricted: 'Reconnect and verify this registration before continuing.',
  interrupted: 'Setup stopped before completion. Resume to recheck the computer safely.',
  failed: 'Setup could not verify this step. Retry or contact support with the reference below.',
}
export type Operation = keyof typeof operations
export type Issue = keyof typeof issues
export const steps = Object.keys(operations) as Operation[]
export const checkpoint = z.strictObject({
  branchId: z.uuid(),
  licenseId: z.uuid(),
  mode: z.enum(['server', 'workstation', 'cloud']),
  reference: z.string().regex(/^[A-F0-9]{12}$/),
  step: z.enum(steps),
  status: z.enum(['running', 'failed', 'repair', 'restricted', 'waiting', 'complete']),
  recovery: recoveryProgress.optional(),
  issue: z.enum(Object.keys(issues) as Issue[]).optional(),
})
export type Checkpoint = z.infer<typeof checkpoint>
export type Summary = Omit<Checkpoint, 'branchId' | 'licenseId'>
export function summary({ mode, reference, step, status, issue, recovery }: Checkpoint): Summary {
  return { mode, reference, step, status, issue, recovery }
}
