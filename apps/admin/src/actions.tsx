import { adminProblem } from '@saree/api-client'
import { refresh } from './refresh'
import { useDraft } from './draft'
import { PlanFields } from './plan-fields'
import { createContext, useContext, useRef, useEffect, useState, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { adminList, adminRequest } from '@saree/api-client'
import { command, needsReason, type Command, type Row } from '@saree/api-contracts/admin'
import { z } from 'zod'
import { X } from 'lucide-react'
import { toast } from 'sonner'
import { done, Secrets, useSession } from './session'
type Action = Command['action']
export type Task = {
  action: Action
  title: string
  base?: Row
  values?: Row
  late?: boolean
  onSaved?: () => void
}
const Dialog = createContext<(task: Task) => void>(() => {})
export const useAction = () => useContext(Dialog)
const company =
  'company.name company.code company.legalName company.email company.phone company.address company.city company.district company.state company.pin company.country company.gstin'
const branch =
  'branch.name branch.code branch.address branch.phone branch.email branch.deploymentMode branch.isHeadOffice'
const assign = 'planId status starts ends'
const fields: Partial<Record<Action, string>> = {
  'company.create': company + ' owner.fullName owner.email owner.phone ' + branch + ' ' + assign,
  'company.edit': company,
  'branch.save': branch,
  'member.create': 'fullName phone role email username branches',
  'member.edit': 'fullName phone role branches',
  'platform.invite': 'fullName email phone',
  'platform.edit': 'fullName phone',
  'subscription.status': 'reason',
  'subscription.extend': 'ends reason',
  'plan.duplicate': 'name',
  'subscription.assign': assign,
  'payment.record': 'amount paid method reference',
  'settings.save':
    'value.name value.email value.phone value.trialDays value.currency value.timezone value.renewalDays value.graceDays value.offlineDays',
  'password.change': 'currentPassword newPassword',
}
export function label(key: string) {
  return (
    (
      {
        gstin: 'GSTIN',
        pin: 'PIN code',
        storageMB: 'Storage (MB)',
        planId: 'Plan',
        id: 'Record ID',
        maxDevices: 'Device limit',
        licenseEnds: 'Period ends',
        licensedAt: 'License issued',
        companyId: 'Company ID',
        planVersion: 'Plan version',
        isHeadOffice: 'Head office',
        createdAt: 'Registered',
        mfa: 'MFA',
        ends: 'Expiry',
        paid: 'Payment date',
        renewalDays: 'Renewal window (days)',
      } as Record<string, string>
    )[key] ?? key.replace(/([A-Z])/g, ' $1').replace(/^./, (v) => v.toUpperCase())
  )
}
export function Modal({
  close,
  title,
  children,
}: {
  title: string
  close: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog
      aria-label={title}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
    >
      <div className="modal-heading">
        <h2>{title}</h2>
        <button type="button" className="icon" aria-label="Close" onClick={close}>
          <X />
        </button>
      </div>
      <div className="modal-body stack">{children}</div>
    </dialog>
  )
}
export function Actions({ children }: { children: ReactNode }) {
  const [task, set] = useState<Task>()
  return (
    <Dialog.Provider value={set}>
      {children}
      {task && <Editor task={task} close={() => set(undefined)} />}
    </Dialog.Provider>
  )
}
export function Editor({
  task,
  close,
  page = false,
}: {
  task: Task
  close: () => void
  page?: boolean
}) {
  const [review, setReview] = useState(false)
  const [initial] = useState(task)
  if (page) task = initial
  const { action, base = {}, values = {}, title } = task
  const [mode, choose] = useState(String(base.status ?? 'TRIAL'))
  const assignment = action === 'company.create' || action === 'subscription.assign'
  const names =
    action === 'subscription.renew'
      ? task.late
        ? ['starts', 'ends']
        : ['ends']
      : action === 'subscription.change'
        ? base.direction === 'UPGRADE'
          ? ['planId', 'paymentId', 'reason']
          : ['planId', 'ends']
        : (fields[action]?.split(' ') ?? []).filter(
            (k) =>
              !assignment ||
              (!(base.status && k === 'status') &&
                (mode !== 'TRIAL' || !['starts', 'ends'].includes(k))),
          )
  if (assignment && mode === 'TRIAL') names.push('manualTrial')
  const session = useSession()
  const [selected, setSelected] = useState<string[]>(
    Array.isArray(values.branches) ? values.branches.map(String) : [],
  )
  const [requestId] = useState(() => crypto.randomUUID())
  const [fresh, verify] = useState(session.fresh),
    [error, fail] = useState(''),
    [result, show] = useState<{
      temporaryPassword?: string | undefined
      token?: string | undefined
      codes?: string[] | undefined
    }>()
  const form = useForm<Record<string, unknown>>({ defaultValues: values })
  const {
    register,
    handleSubmit,
    formState: { isSubmitting, isDirty },
  } = form
  const draft = useDraft(
    isDirty || JSON.stringify(selected) !== JSON.stringify(values.branches ?? []),
    isSubmitting,
  )
  const [conflict, setConflict] = useState(false)
  const client = useQueryClient()
  const plans = useQuery({
    queryKey: ['published'],
    queryFn: () => adminList('plans', { size: 250, status: 'PUBLISHED' }),
    enabled: names.includes('planId'),
  })
  const transfer = action === 'member.access' && base.operation === 'TRANSFER'
  const owners = useQuery({
    queryKey: ['successors', base.companyId],
    enabled: transfer,
    queryFn: async () => {
      const options: Row[] = []
      for (let page = 1; ; page++) {
        const { rows, total } = await adminList('members', {
          companyId: String(base.companyId),
          status: 'ACTIVE',
          size: 250,
          page,
        })
        options.push(...rows.filter((row) => row.role === 'COMPANY_OWNER' && row.enrolled))
        if (page * 250 >= total) return options
      }
    },
  })
  const payments = useQuery({
    queryKey: ['confirmed-payments', base.companyId],
    queryFn: () => adminList('payments', { companyId: String(base.companyId), size: 250 }),
    enabled: names.includes('paymentId'),
  })
  const branches = useQuery({
    queryKey: ['active', base.companyId],
    queryFn: () =>
      adminList('branches', { size: 250, companyId: String(base.companyId), status: 'ACTIVE' }),
    enabled: names.includes('branches'),
  })
  const submit = handleSubmit(async (raw) => {
    fail('')
    const { confirm, otp, auditReason, ...rest } = raw
    if (action === 'plan.save' || action === 'plan.revise') {
      const input = { ...(rest.terms as Row) }
      delete input.modules
      if (input.storageMB !== 'UNLIMITED')
        input.storageMB = {
          quantity: String(input.storageMB ?? ''),
          unit: rest.storageUnit ?? 'MB',
        }
      delete rest.storageUnit
      rest.terms = input
    }
    if (names.includes('branches')) rest.branches = selected
    if (assignment) {
      if (mode === 'TRIAL') {
        delete rest.starts
        delete rest.ends
        if (!rest.manualTrial) {
          rest.pendingTrial = true
          delete rest.manualTrial
        }
      } else delete rest.manualTrial
    }
    if (action === 'subscription.change' && base.direction === 'UPGRADE') {
      if (!rest.paymentId) delete rest.paymentId
      if (!rest.reason) delete rest.reason
      if (!rest.paymentId && !rest.reason) {
        fail('Choose a confirmed payment or give an override reason.')
        return
      }
    }
    const parsed = command.safeParse({ ...rest, ...base, action })
    if (!parsed.success) {
      fail(parsed.error.issues.map((i) => i.path.join('.') + ' — ' + i.message).join(' · '))
      return
    }
    if (page && !review) {
      setReview(true)
      return
    }
    if (confirm !== action) {
      fail('Type ' + action + ' to confirm.')
      return
    }
    try {
      if (!fresh) {
        await adminRequest('reauth', done, { code: otp })
        verify(true)
      }
      const response = await adminRequest(
        'command',
        z.object({
          ok: z.literal(true),
          temporaryPassword: z.string().optional(),
          token: z.string().optional(),
          codes: z.array(z.string()).optional(),
        }),
        { command: parsed.data, confirm, requestId, reason: auditReason },
      )
      // A successful invitation can fill the last seat. Refetch on returning to
      // the record so a capacity update cannot unmount the one-time setup link.
      draft.commit()
      await refresh(client, action, page)
      task.onSaved?.()
      if (response.token || response.codes || response.temporaryPassword) show(response)
      else {
        toast.success('Changes saved')
        close()
      }
    } catch (e) {
      const code = (e as Error).message
      if (code === 'CONFLICT') {
        setConflict(true)
        await refresh(client, action, page)
      }
      if (code === 'FRESH_MFA_REQUIRED') {
        verify(false)
        fail('Please verify your identity again.')
      } else
        fail(
          code === 'CONFLICT'
            ? action.startsWith('plan.')
              ? 'Plan changed or unavailable. Check the name and usage, then reopen the latest record.'
              : 'Change blocked. Check for duplicate values, plan limits or protected accounts.'
            : code === 'INVALID_CREDENTIALS'
              ? action === 'password.change'
                ? 'Check your current password and use a different new password.'
                : 'Try a new authenticator code.'
              : adminProblem(e),
        )
    }
  })
  function field(path: string) {
    const key = path.split('.').pop()!,
      numeric = /^(trialDays|offlineDays|graceDays|renewalDays)/.test(key),
      date = ['starts', 'ends', 'paid'].includes(key),
      check = ['mobile', 'offline', 'isHeadOffice', 'manualTrial'].includes(key)
    const options: Record<string, string[]> = {
      role:
        action === 'member.edit'
          ? values.role === 'COMPANY_OWNER'
            ? ['COMPANY_OWNER']
            : ['COMPANY_ADMIN', 'EMPLOYEE']
          : ['COMPANY_OWNER', 'COMPANY_ADMIN', 'EMPLOYEE'],
      deploymentMode:
        base.id && values.branch
          ? [String((values.branch as Row).deploymentMode)]
          : ['LOCAL', 'CLOUD'],
      status: ['TRIAL', 'ACTIVE'],
    }
    const props = register(path, {
      ...(key === 'status'
        ? { onChange: (e: { target: { value: string } }) => choose(e.target.value) }
        : numeric
          ? { valueAsNumber: true }
          : date
            ? { setValueAs: (v: string) => (v ? new Date(v).toISOString() : undefined) }
            : ['email', 'username'].includes(path) && action === 'member.create'
              ? { setValueAs: (v: string) => v || undefined }
              : {}),
    })
    if (key === 'branches')
      return (
        <div key={path} className="wide stack">
          Authorized branches
          {branches.data?.rows.map((r) => (
            <label className="inline" key={String(r.id)}>
              <input
                type="checkbox"
                checked={selected.includes(String(r.id))}
                onChange={(e) =>
                  setSelected(
                    e.target.checked
                      ? [...selected, String(r.id)]
                      : selected.filter((v) => v !== r.id),
                  )
                }
              />
              {String(r.name)}
            </label>
          ))}
          {branches.isPending ? (
            'Loading branches...'
          ) : branches.isError ? (
            <button type="button" onClick={() => branches.refetch()}>
              Retry loading branches
            </button>
          ) : (
            !branches.data.total && 'No active branches available'
          )}{' '}
          {branches.data &&
            selected
              .filter((id) => !branches.data.rows.some((r) => r.id === id))
              .map((id) => (
                <label key={id} className="inline">
                  {' '}
                  <input
                    type="checkbox"
                    checked
                    onChange={() => setSelected(selected.filter((v) => v !== id))}
                  />{' '}
                  Branch outside active results. Uncheck to remove this assignment.{' '}
                </label>
              ))}
        </div>
      )
    return (
      <label key={path} className={check ? 'inline' : ''}>
        {key === 'offlineDays'
          ? 'Offline validity (1–7 days, platform-wide)'
          : key === 'manualTrial'
            ? 'Start trial now (leave unchecked to start on first desktop or server activation)'
            : key === 'paymentId'
              ? 'Confirmed payment'
              : key === 'reason' && base.direction === 'UPGRADE'
                ? 'Override reason'
                : label(key)}
        {key === 'paymentId' ? (
          <select {...props}>
            <option value="">Use an override reason</option>
            {payments.data?.rows.map((p) => (
              <option key={String(p.id)} value={String(p.id)}>
                {String(p.reference)} - {String(p.currency)} {String(p.amount)}
              </option>
            ))}
          </select>
        ) : key === 'planId' ? (
          <select {...props} required>
            <option value="">Select a published plan</option>
            {plans.data?.rows.map((p) => (
              <option value={String(p.id)} key={String(p.id)}>
                {String(p.name)}
              </option>
            ))}
          </select>
        ) : options[key] ? (
          <select {...props}>
            {options[key].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        ) : (
          <input
            {...props}
            min={key === 'offlineDays' ? 1 : numeric ? 0 : undefined}
            max={key === 'offlineDays' ? 7 : undefined}
            type={
              check
                ? 'checkbox'
                : date
                  ? 'datetime-local'
                  : numeric
                    ? 'number'
                    : key === 'email'
                      ? 'email'
                      : key.endsWith('Password')
                        ? 'password'
                        : 'text'
            }
            placeholder={
              key === 'currency'
                ? 'ISO currency code'
                : ['monthly', 'yearly', 'amount'].includes(key)
                  ? '0.00'
                  : undefined
            }
          />
        )}
      </label>
    )
  }
  const dismiss = () => {
    if (!isSubmitting && (page || draft.leave())) close()
  }
  const cancelReview = () => {
    if (!isSubmitting) {
      setReview(false)
      fail('')
      form.resetField('confirm')
      form.resetField('otp')
    }
  }
  const confirmation = (
    <>
      {' '}
      {transfer && (
        <>
          <p>
            Transfer to an enrolled owner of this company. The previous owner will lose membership
            access and be signed out.
          </p>
          <label>
            Receiving owner
            <select required {...register('successorId')}>
              <option value="">Choose an active owner</option>
              {owners.data
                ?.filter((row) => row.id !== base.id)
                .map((row) => (
                  <option key={String(row.id)} value={String(row.id)}>
                    {String(row.fullName)} ? {String(row.email)}
                  </option>
                ))}
            </select>
          </label>
          {owners.isPending && <p>Loading owners?</p>}
          {owners.isError && (
            <button type="button" onClick={() => owners.refetch()}>
              Retry loading owners
            </button>
          )}
        </>
      )}
      {base.operation === 'UNBAN' || base.status === 'UNBAN' ? (
        <p>Access remains suspended until you activate this account separately.</p>
      ) : null}
      {!fresh && (
        <label>
          New authenticator or recovery code
          <input required {...register('otp')} />
        </label>
      )}
      {needsReason(action) && !form.watch('reason') && (
        <label>
          Reason for this change
          <input required maxLength={300} pattern=".*\S.*" {...register('auditReason')} />
        </label>
      )}
      <label>
        Type {action} to confirm
        <input required autoComplete="off" {...register('confirm')} />
      </label>
      {error && <p role="alert">{error}</p>}
      {page && conflict && (
        <p>
          Your draft is still here.{' '}
          <a href={location.pathname} target="_blank" rel="noreferrer">
            Compare with the latest record
          </a>{' '}
          in a new tab. Reapply your changes there if the record changed.
        </p>
      )}
      <div className="end">
        <button type="button" onClick={page ? cancelReview : dismiss} disabled={isSubmitting}>
          Cancel
        </button>
        <button className="primary" disabled={isSubmitting}>
          {isSubmitting ? 'Saving…' : 'Confirm'}
        </button>
      </div>
    </>
  )
  const content = result?.codes ? (
    <Secrets items={result.codes} close={close} />
  ) : result?.temporaryPassword ? (
    <>
      <h2>Temporary password</h2>
      <p>
        Share privately with the employee. It will only be shown once and must be changed at
        sign-in.
      </p>
      <code>{String(result.temporaryPassword)}</code>
      <button onClick={close}>Close</button>
    </>
  ) : result?.token ? (
    <div className="stack">
      <h2>One-time password setup link</h2>
      <p>Share privately with the intended recipient. This link expires after 24 hours.</p>
      <code>{location.origin + '/setup#' + result.token}</code>
      <button onClick={close}>Done</button>
    </div>
  ) : (
    <form className="stack" onSubmit={submit}>
      {(action === 'plan.save' || action === 'plan.revise') && (
        <PlanFields form={form} revision={action === 'plan.revise'} />
      )}
      {action === 'plan.duplicate' && (
        <p>Creates an independent draft with a unique name and a copy of the current terms.</p>
      )}
      {action === 'plan.status' && base.status === 'ARCHIVED' && (
        <p>Stop new assignments. Existing subscriptions retain their terms.</p>
      )}
      {action === 'plan.status' && base.status === 'PUBLISHED' && (
        <p>Only new assignments use the newly published terms.</p>
      )}
      {action === 'subscription.renew' && (
        <p>
          {task.late
            ? 'Enter the authorized effective date and new expiry.'
            : 'The next period starts at the existing expiry.'}
        </p>
      )}
      {base.direction === 'DOWNGRADE' && (
        <p>
          Select a published plan and next period expiry. Usage will be checked again at cutover.
        </p>
      )}
      {names.includes('planId') && !plans.data?.total && (
        <p>
          {plans.isError
            ? 'Unable to load plans.'
            : plans.isPending
              ? 'Loading plans...'
              : 'Publish a plan before assignment.'}
        </p>
      )}
      {action === 'member.create' && (
        <p>Owners require email. Other users require a company username.</p>
      )}
      {action === 'platform.invite' && (
        <p>This grants Super Admin access after setup and mandatory MFA enrollment.</p>
      )}
      {Array.from(new Set(names.map((v) => (v.includes('.') ? v.split('.')[0]! : 'main')))).map(
        (group) => (
          <fieldset key={group}>
            {group !== 'main' && <legend>{label(group)}</legend>}
            {names
              .filter((n) => (group === 'main' ? !n.includes('.') : n.startsWith(group + '.')))
              .map(field)}
          </fieldset>
        ),
      )}
      {!page ? (
        confirmation
      ) : review ? (
        <Modal title={'Confirm ' + title} close={cancelReview}>
          {confirmation}
        </Modal>
      ) : (
        <>
          {error && <p role="alert">{error}</p>}
          <div className="end">
            <button type="button" onClick={dismiss}>
              Cancel
            </button>
            <button className="primary" disabled={isSubmitting}>
              Review changes
            </button>
          </div>
        </>
      )}
    </form>
  )
  if (!page || result)
    return (
      <Modal title={title} close={dismiss}>
        {content}
      </Modal>
    )
  return (
    <section className="editor-page stack">
      <h1>{title}</h1>
      {content}
    </section>
  )
}
