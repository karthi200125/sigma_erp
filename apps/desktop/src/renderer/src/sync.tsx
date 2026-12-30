import type { SyncStatus } from '@saree/api-contracts/sync'
const time = (v: number | null) => (v ? new Date(v).toLocaleString() : 'Never')
const help = {
  CONFLICT: 'Ask an administrator to review conflicting versions.',
  INVALID: 'Check for an application update.',
  OFFLINE: 'Check internet connectivity.',
  FILE: 'Check storage and connectivity. The file is queued.',
  RESTRICTED: 'Ask an administrator to check sync access.',
}
export function SyncPanel({
  state,
  request,
  configure,
}: {
  state: SyncStatus
  request?: () => void
  configure?: (automatic: boolean) => void
}) {
  return (
    <section aria-label="Cloud sync">
      <h2>Cloud sync</h2>
      <p role="status">{state.busy ? 'Syncing...' : state.online ? 'Online' : 'Offline'}</p>
      <dl className="checklist">
        <div>
          <dt>Pending transactions</dt>
          <dd>{state.pending}</dd>
        </div>
        <div>
          <dt>Pending files</dt>
          <dd>{state.files}</dd>
        </div>
        <div>
          <dt>Last success</dt>
          <dd>{time(state.success)}</dd>
        </div>
      </dl>
      {state.issue && (
        <p className="warning">
          {help[state.issue]} {state.retry && 'Next check ' + time(state.retry)}
        </p>
      )}
      <button
        className="secondary"
        disabled={!configure || state.busy}
        aria-pressed={state.automatic}
        onClick={() => configure?.(!state.automatic)}
      >
        Automatic sync {state.automatic ? 'on' : 'off'}
      </button>
      <button disabled={!request || state.busy} onClick={request}>
        Sync now
      </button>
    </section>
  )
}
