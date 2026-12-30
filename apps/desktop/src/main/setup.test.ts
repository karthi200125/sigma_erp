import { randomUUID } from 'node:crypto'
import { it, expect, vi } from 'vitest'
import type { DesktopWorkspace } from '@saree/api-client'
import { configure } from './setup'
import { requirement, portAvailable } from './preflight'
import { createServer } from 'node:net'
import { once } from 'node:events'
import type { Checkpoint } from '../setup'

const deviceId = randomUUID()
const workspace = {
  deviceId,
  serverId: deviceId,
  branchId: randomUUID(),
  licenseId: randomUUID(),
  kind: 'SERVER',
  deploymentMode: 'LOCAL',
  readOnly: false,
} as DesktopWorkspace
it('rechecks interrupted and failed steps with the same reference and blocks identity changes', async () => {
  const saved: Checkpoint[] = []
  const persist = async (s: Checkpoint) => {
    saved.push(s)
  }
  const progress = vi.fn()
  const failure = await configure(workspace, undefined, persist, progress, async (step) =>
    step === 'storage' ? 'protected' : undefined,
  )
  expect(failure.status).toBe('failed')
  expect(saved.at(-2)).toMatchObject({ step: 'storage', status: 'running' })
  const verify = vi.fn(async () => undefined)
  const success = await configure(workspace, saved.at(-2), persist, progress, verify)
  expect(success.status).toBe('complete')
  expect(success.reference).toBe(failure.reference)
  expect(verify.mock.calls).toHaveLength(7)
  expect(await configure(workspace, success, persist, progress, verify)).toEqual(success)
  expect(
    (await configure({ ...workspace, branchId: randomUUID() }, success, persist, progress, verify))
      .status,
  ).toBe('repair')
  expect(
    (await configure({ ...workspace, serverId: null }, success, persist, progress, verify)).status,
  ).toBe('restricted')
  expect(JSON.stringify(progress.mock.calls)).not.toContain(workspace.branchId)
})
it('never installs a server for workstation or cloud registrations', async () => {
  const run = vi.fn(async () => undefined)
  for (const deploymentMode of ['CLOUD', 'LOCAL'] as const) {
    const state = await configure(
      { ...workspace, kind: 'DESKTOP', deploymentMode },
      undefined,
      async () => {},
      () => {},
      run,
    )
    expect(state.status).toBe(deploymentMode === 'LOCAL' ? 'waiting' : 'complete')
  }
  expect(run).not.toHaveBeenCalled()
})
it('detects storage, permission and real loopback conflicts', async () => {
  const ok = {
    supported: true,
    available: 200,
    required: 100,
    existing: false,
    accessible: true,
    port: true,
  }
  expect(requirement({ ...ok, available: 1 })).toBe('space')
  expect(requirement({ ...ok, accessible: false })).toBe('permissions')
  expect(requirement({ ...ok, existing: true })).toBe('existing')
  const socket = createServer().listen(0, '127.0.0.1')
  await once(socket, 'listening')
  try {
    const address = socket.address()
    if (!address || typeof address === 'string') throw Error()
    expect(requirement({ ...ok, port: await portAvailable(address.port) })).toBe('port')
  } finally {
    socket.close()
  }
})

it('keeps partial replacements out of login and resumes with checkpoint progress', async () => {
  const persist = vi.fn(),
    progress = vi.fn()
  const run = async (stage: 'interrupted' | 'completed', prior?: Checkpoint) =>
    configure(workspace, prior, persist, progress, async (step, notify) => {
      if (step === 'storage')
        notify({
          stage,
          received: stage === 'completed' ? 8 : 4,
          total: 8,
          checkpoint: new Date().toISOString(),
        })
      return undefined
    })
  const failed = await run('interrupted')
  expect(failed.status).toBe('failed')
  const finished = await run('completed', failed)
  expect(finished.status).toBe('complete')
  expect(finished.reference).toBe(failed.reference)
  expect(finished.recovery?.received).toBe(8)
})
