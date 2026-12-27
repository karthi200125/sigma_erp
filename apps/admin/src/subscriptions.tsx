import type { Row } from '@saree/api-contracts/admin'
import type { useAction } from './actions'

export function SubscriptionActions({ row, act }: { row: Row; act: ReturnType<typeof useAction> }) {
  const { companyId, revision, status, kind, cancelAtEnd, nextPlanId, name } = row
  const base = { companyId, revision }
  const title = (operation: string) => operation + ' · ' + name
  const suspended = status === 'SUSPENDED'
  const trial = kind === 'TRIAL'
  const cancelled = status === 'CANCELLED'
  const pendingTrial = trial && !row.starts && !row.ends
  const allowChange = !cancelled && !cancelAtEnd && !nextPlanId
  return (
    <>
      {pendingTrial && (
        <p>Trial starts on the first authorized desktop or branch server activation.</p>
      )}
      {!pendingTrial && !cancelled && (
        <button
          onClick={() =>
            act({
              title: title(suspended ? 'Resume subscription' : 'Suspend subscription'),
              action: 'subscription.status',
              base: { ...base, status: suspended ? 'RESUME' : 'SUSPENDED' },
            })
          }
        >
          {suspended ? 'Resume subscription' : 'Suspend subscription'}
        </button>
      )}
      {!pendingTrial && !cancelled && !cancelAtEnd && (
        <button
          onClick={() =>
            act({
              title: title('Cancel at period end'),
              action: 'subscription.status',
              base: { ...base, status: 'CANCELLED' },
            })
          }
        >
          Cancel at period end
        </button>
      )}
      {!pendingTrial && allowChange && trial && (
        <button
          onClick={() => act({ title: title('Extend trial'), action: 'subscription.extend', base })}
        >
          Extend trial
        </button>
      )}
      {allowChange && !trial && (
        <button
          onClick={() =>
            act({
              title: title('Renew subscription'),
              action: 'subscription.renew',
              base,
              late: row.lateRenewal === true,
            })
          }
        >
          Renew subscription
        </button>
      )}
      {(cancelled || (allowChange && trial && !suspended)) && (
        <button
          onClick={() =>
            act({
              title: title('Assign paid plan'),
              action: 'subscription.assign',
              base: { companyId, status: 'ACTIVE' },
            })
          }
        >
          Assign paid plan
        </button>
      )}
      {allowChange && status === 'ACTIVE' && (
        <>
          <button
            onClick={() =>
              act({
                title: title('Upgrade plan'),
                action: 'subscription.change',
                base: { ...base, direction: 'UPGRADE' },
              })
            }
          >
            Upgrade plan
          </button>
          <button
            onClick={() =>
              act({
                title: title('Schedule downgrade'),
                action: 'subscription.change',
                base: { ...base, direction: 'DOWNGRADE' },
              })
            }
          >
            Schedule downgrade
          </button>
        </>
      )}
      {status === 'GRACE' && (
        <p>
          Expired. Normal access continues until {new Date(String(row.graceEnds)).toLocaleString()}.
        </p>
      )}
      {cancelAtEnd === true && !cancelled && <p>Cancellation scheduled at expiry.</p>}
      {row.downgradeBlocked === true && <p>Downgrade blocked by current usage.</p>}
    </>
  )
}
