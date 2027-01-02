import { useState } from 'react'
import { Button, DataTable, Dialog, Field } from './patterns'
import { Filter, Find } from './people-controls'
import { date } from './people-list'
import { names, type Right } from './access-model'
import type { PageProps } from './directory'
export function Sessions({ data, user, ask }: PageProps) {
  const [q, search] = useState('')
  return (
    <section className="directory-list">
      <div className="tools">
        <Find label="Search sessions" value={q} change={search} />
        <span>Last reported sessions · not live presence</span>
      </div>
      <DataTable
        columns={['Employee', 'Device & branch', 'Signed in', 'Last activity', 'Session', 'Action']}
        rows={data.sessions.flatMap((s) => {
          const m = data.members.find((v) => v.id === s.member)
          if (
            !m ||
            !(m.name + ' ' + m.username + ' ' + s.device).toLowerCase().includes(q.toLowerCase())
          )
            return []
          return [
            {
              id: s.id,
              cells: [
                m.name,
                <>
                  {s.current && <strong className="here">This computer</strong>}
                  {s.device}
                </>,
                date(s.started, data.display),
                date(s.used, data.display),
                <>
                  {s.status ?? 'Unknown'}
                  <small>{s.local ? 'Local access' : 'Cloud access'}</small>
                </>,
                s.status === 'Active' &&
                !m.protected &&
                (user.roles.includes('COMPANY_OWNER') ||
                  user.permissions.includes('employees.update')) ? (
                  <Button
                    onClick={() =>
                      ask({ kind: 'terminate', id: m.id, session: s.id }, [
                        s.device,
                        'Signs out this session only. The device remains registered.',
                      ])
                    }
                  >
                    Sign out
                  </Button>
                ) : m.protected ? (
                  'Protected'
                ) : (
                  '—'
                ),
              ],
            },
          ]
        })}
        empty="No reported sessions match."
      />
      <p>
        Local access may remain valid after sign-out. Offline devices update on verification or
        expiry. Signing out does not block a device.
      </p>
      {user.roles.includes('COMPANY_OWNER') && (
        <>
          <h2>Registered devices</h2>
          <DataTable
            columns={['Branch & device', 'Registration', 'Last seen']}
            rows={data.devices.map((d) => ({
              id: d.id,
              cells: [d.name, d.status, date(d.seen, data.display)],
            }))}
            empty="No registered devices."
          />
        </>
      )}
    </section>
  )
}
const verbs: Record<string, string> = {
  'directory.access': 'Changed access',
  'settings.profile': 'Updated company profile',
  'settings.logo': 'Changed company logo',
  'settings.branch': 'Saved branch',
  'settings.progress': 'Reviewed company setup',
  'settings.preferences': 'Changed business preferences',
  'settings.status.RESTORE': 'Restored branch',
  'settings.status.ARCHIVED': 'Archived branch',
  'settings.status.INACTIVE': 'Disabled branch',
  'settings.status.ACTIVE': 'Activated branch',
  'directory.create': 'Created employee',
  'directory.edit': 'Edited account',
  'directory.TEMPORARY': 'Reset password',
  'directory.REVOKE': 'Signed out all sessions',
  'directory.ACTIVE': 'Activated account',
  'directory.INACTIVE': 'Deactivated account',
  'directory.template': 'Saved template',
  'directory.inherited': 'Updated template access',
  'directory.delete': 'Deleted template',
  'directory.terminate': 'Ended session',
  'directory.verified': 'Verified password',
  'directory.failed': 'Password check failed',
  'desktop.login': 'Signed in',
  'desktop.invalid': 'Sign-in failed',
  'desktop.logout': 'Signed out',
  'desktop.lock': 'Locked computer',
  'desktop.switch': 'Switched user',
  'setup.owner': 'Set up owner account',
  'setup.staff': 'Set up staff account',
  'employee.temporary': 'Reset password',
}
export function Activity({ data }: PageProps) {
  const [person, employee] = useState(''),
    [action, filter] = useState(''),
    [branch, choose] = useState(''),
    [result, outcome] = useState(''),
    [from, start] = useState(''),
    [to, end] = useState(''),
    [event, inspect] = useState<(typeof data.events)[number]>()
  const label = (k: string) => verbs[k] ?? 'Account activity'
  const list = data.events.filter((e) => {
    const day = new Date(e.time).toLocaleDateString('sv-SE', { timeZone: data.display?.zone })
    return (
      (!person || [e.target, e.actor].includes(person)) &&
      (!action || label(e.event) === action) &&
      (!branch || (e.branch ?? 'Not recorded') === branch) &&
      (!result || e.outcome === result) &&
      (!from || day >= from) &&
      (!to || day <= to)
    )
  })
  return (
    <section className="directory-list">
      <div className="tools">
        <Filter
          label="All employees"
          value={person}
          change={employee}
          items={data.events.flatMap((e) => [e.actor, e.target]).filter(Boolean)}
        />
        <Filter
          label="All actions"
          value={action}
          change={filter}
          items={data.events.map((e) => label(e.event))}
        />
        <Filter
          label="All branches"
          value={branch}
          change={choose}
          items={data.events.map((e) => e.branch ?? 'Not recorded')}
        />
        <Filter
          label="All results"
          value={result}
          change={outcome}
          items={data.events.map((e) => e.outcome ?? 'Unknown')}
        />
        <label>
          From
          <Field type="date" value={from} onChange={(e) => start(e.target.value)} />
        </label>
        <label>
          To
          <Field type="date" value={to} onChange={(e) => end(e.target.value)} />
        </label>
      </div>
      <DataTable
        columns={['Time', 'Performed by', 'Action', 'Employee', 'Branch', 'Result', 'Details']}
        empty="No matching activity in the last 100 events."
        rows={list.map((e) => ({
          id: e.id,
          cells: [
            date(e.time, data.display),
            e.actor,
            label(e.event),
            e.target || '—',
            e.branch || 'Not recorded',
            e.outcome || 'Unknown',
            <Button onClick={() => inspect(e)}>View</Button>,
          ],
        }))}
      />
      <p>Latest 100 events · Read only</p>
      {event && (
        <Dialog title={label(event.event)} close={() => inspect(undefined)}>
          <p>
            {event.actor} · {date(event.time, data.display)}
          </p>
          <p>Employee · {event.target || 'Not recorded'}</p>
          <p>Branch · {event.branch || 'Not recorded'}</p>
          <p>Result · {event.outcome || 'Unknown'}</p>
          <strong>Changes and reason</strong>
          <p>
            {event.reason
              .replace(
                /\b(?:branches|employees|roles)\.\w+/g,
                (k) => names[k as Right] ?? 'Permission',
              )
              .replace(/COMPANY_ADMIN/g, 'Administrator')
              .replace(/EMPLOYEE/g, 'Staff') || 'No details recorded.'}
          </p>
        </Dialog>
      )}
    </section>
  )
}
