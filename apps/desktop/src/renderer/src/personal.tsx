import { useState } from 'react'
import { AppearanceButton } from './display'
import { Panel, Button } from './patterns'
import type { UserAccess } from '@saree/api-contracts/devices'

export const sidebarKey = (user: UserAccess) =>
  'sigma.sidebar.' + user.companyId + '.' + user.membershipId
export function Personal({
  title,
  user,
  change,
  lock,
  offline,
}: {
  title: string
  user: UserAccess
  change: () => void
  lock: () => void
  offline: boolean
}) {
  const key = sidebarKey(user)
  const [hidden, set] = useState(() => localStorage.getItem(key) === 'hidden')
  return (
    <section className="company-editor">
      <Panel
        title={
          title === 'Appearance'
            ? 'Zoom and interface density'
            : title === 'Personal Preferences'
              ? 'Start-up on this computer'
              : 'Protect your account'
        }
      >
        {title === 'Appearance' ? (
          <>
            <p>Adjust text size and row spacing for this installation.</p>
            <AppearanceButton />
          </>
        ) : title === 'Personal Preferences' ? (
          <label>
            <input
              type="checkbox"
              checked={hidden}
              onChange={(e) => {
                localStorage.setItem(key, e.target.checked ? 'hidden' : 'visible')
                set(e.target.checked)
              }}
            />{' '}
            Start with the sidebar collapsed on this computer. Applies at your next sign-in.
          </label>
        ) : (
          <>
            <p>
              Lock your workspace before leaving this computer. Password changes require an online
              connection.
            </p>
            <Button onClick={lock}>Lock now</Button>{' '}
            <Button disabled={offline} onClick={change}>
              Change password
            </Button>
          </>
        )}
      </Panel>
    </section>
  )
}
