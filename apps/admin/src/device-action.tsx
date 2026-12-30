import { refresh } from './refresh'
import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { adminRequest } from '@saree/api-client'
import type { Row } from '@saree/api-contracts/admin'
import { activationChoice, issueResult, type DeviceKind } from '@saree/api-contracts/devices'
import { Modal } from './actions'
import { done, useSession } from './session'
import { display, get } from './table'

export const types: Record<DeviceKind, string> = {
  SERVER: 'Main branch server',
  DESKTOP: 'Desktop',
  MOBILE: 'Mobile',
}
export const names = {
  issue: 'Generate code',
  replace: 'Replace',
  revokeCode: 'Revoke code',
  block: 'Block',
  unblock: 'Unblock',
  revoke: 'Revoke',
}
export type DeviceTask = { action: keyof typeof names; row?: Row }
const notice = {
  issue:
    'The code expires in one hour. It reserves no slot. Share it only with the intended installer.',
  replace:
    'The current registration stays active until the replacement code is redeemed for this branch and device type.',
  revokeCode: 'Permanently invalidate this unused code.',
  block:
    'Deny cloud access and replacement while retaining the registration and any occupied slot.',
  unblock: 'Remove this block. Company, branch and subscription restrictions still apply.',
  revoke: 'Permanently retire the device and invalidate its pending replacement codes.',
}
export function Recheck({ retry }: { retry: () => void }) {
  const [busy, set] = useState(false),
    [error, fail] = useState('')
  return (
    <form
      className="detail-group stack"
      onSubmit={async (e) => {
        e.preventDefault()
        const code = new FormData(e.currentTarget).get('code')
        set(true)
        try {
          await adminRequest('reauth', done, { code })
          retry()
        } catch {
          fail('Verification failed. Use a new code and try again.')
        } finally {
          set(false)
        }
      }}
    >
      <h2>Verify access to devices</h2>
      <label>
        Authenticator or recovery code
        <input name="code" autoComplete="one-time-code" required />
      </label>
      {error && <p role="alert">{error}</p>}
      <div>
        <button disabled={busy} className="primary">
          {busy ? 'Verifying…' : 'Verify access'}
        </button>
      </div>
    </form>
  )
}

export function DeviceAction({
  company,
  branches,
  initial,
  requireReady,
  task,
  close,
}: {
  company: Row
  branches: Row[]
  initial: string
  requireReady: boolean
  task: DeviceTask
  close: () => void
}) {
  const { action, row } = task
  const [branchId, choose] = useState(row ? get(row, 'branchId') : initial)
  const branch = branches.find((b) => b.id === branchId)
  const kind = activationChoice(branch?.deploymentMode, branch?.hasServer === true)
  const waiting =
    branch?.deploymentMode === 'LOCAL' && kind === 'DESKTOP' && branch.serverStage !== 'READY'
  const [secret, show] = useState<{ code: string; expiresAt: string }>()
  const [busy, set] = useState(false),
    [error, fail] = useState(''),
    [fresh, verify] = useState(useSession().fresh)
  const [requestId] = useState(() => crypto.randomUUID())
  const client = useQueryClient()
  const issue = action === 'issue'
  const type = row ? (get(row, 'kind') as DeviceKind) : kind
  const full =
    company.maxDevices !== 'UNLIMITED' && Number(company.devices) >= Number(company.maxDevices)
  const disabled =
    issue &&
    (!branch || branch.status !== 'ACTIVE'
      ? 'Choose an active branch.'
      : waiting && requireReady
        ? 'Finish Main Server setup before adding desktops.'
        : kind === 'DESKTOP' && full
          ? 'No slots available. Revoke a device or upgrade the plan.'
          : '')
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy || disabled) return
    const data = new FormData(e.currentTarget)
    const reason = String(data.get('reason') ?? '').trim()
    if (!reason || data.get('confirm') !== action)
      return fail('Give a reason and type ' + action + ' to confirm.')
    set(true)
    fail('')
    try {
      if (!fresh) {
        await adminRequest('reauth', done, { code: data.get('otp') })
        verify(true)
      }
      const command = {
        action,
        companyId: company.id,
        branchId,
        reason,
        ...(issue
          ? { kind }
          : action === 'revokeCode'
            ? { codeId: row?.id }
            : { deviceId: row?.id }),
      }
      const request = { command, requestId, confirm: action }
      if (issue || action === 'replace') show(await adminRequest('devices', issueResult, request))
      else {
        await adminRequest('devices', done, request)
        toast.success('Device access updated')
        close()
      }
      void refresh(client, 'device')
    } catch (e) {
      const message = (e as Error).message
      if (message === 'FRESH_MFA_REQUIRED') verify(false)
      if (message === 'CONFLICT') void refresh(client, 'device')
      fail(
        message === 'CONFLICT'
          ? 'Registration or capacity changed. Close and review the latest records.'
          : message === 'FRESH_MFA_REQUIRED'
            ? 'Verify your identity again.'
            : message === 'INVALID_CREDENTIALS'
              ? 'Check your authenticator code.'
              : 'Request not confirmed. Check the activity and codes before trying again.',
      )
    } finally {
      set(false)
    }
  }
  return (
    <Modal
      title={secret ? 'One-time activation code' : names[action] + ' · ' + get(company, 'name')}
      close={() => {
        if (!busy) close()
      }}
    >
      {secret ? (
        <>
          <p>
            {types[type]} · {branch?.name as string} · Expires {display(secret, 'expiresAt')}
          </p>
          <p>Save this code privately now. You cannot retrieve it after closing this dialog.</p>
          <code className="activation-value">{secret.code}</code>
          <div className="end">
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(secret.code)
                  toast.success('Code copied')
                } catch {
                  toast.error('Select the code and copy it manually.')
                }
              }}
            >
              Copy code
            </button>
            <button className="primary" onClick={close}>
              Done
            </button>
          </div>
        </>
      ) : (
        <form className="stack" onSubmit={submit}>
          {issue ? (
            <>
              <label>
                Branch
                <select required value={branchId} onChange={(e) => choose(e.target.value)}>
                  <option value="">Choose a branch</option>
                  {branches
                    .filter((b) => b.status === 'ACTIVE')
                    .map((b) => (
                      <option key={String(b.id)} value={String(b.id)}>
                        {get(b, 'name')} · {get(b, 'code')}
                      </option>
                    ))}
                </select>
              </label>
              {branch && (
                <div className="stack">
                  <strong>{types[kind]}</strong>
                  <p>
                    {kind === 'SERVER'
                      ? branch.serverStage === 'ACTIVATION_PENDING'
                        ? 'A Main Server code is pending. Only the first successful registration can become authoritative.'
                        : 'Activate the Main Server first. Setup continues on that computer.'
                      : waiting
                        ? 'Main Server setup is incomplete. Secure workstation pairing is not available yet.'
                        : branch.deploymentMode === 'CLOUD'
                          ? 'Cloud connection. No local database is required.'
                          : 'This desktop will connect through the branch Main Server.'}
                  </p>
                </div>
              )}
            </>
          ) : (
            row && (
              <strong>
                {get(row, 'branch')} · {types[type]} · {get(row, 'reference')}
              </strong>
            )
          )}
          <p>{notice[action]}</p>
          {disabled && <p className="action-note">{disabled}</p>}
          <label>
            Reason
            <input name="reason" required maxLength={300} />
          </label>
          {!fresh && (
            <label>
              Authenticator or recovery code
              <input required name="otp" autoComplete="one-time-code" />
            </label>
          )}
          <label>
            Type {action} to confirm
            <input required name="confirm" autoComplete="off" />
          </label>
          {error && <p role="alert">{error}</p>}
          <div className="end">
            <button type="button" onClick={close} disabled={busy}>
              Cancel
            </button>
            <button className="primary" disabled={!!disabled || busy}>
              {busy ? 'Saving…' : 'Confirm'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  )
}
