import { createConnection } from 'node:net'
import { resolve } from 'node:path'
import type { activation } from './activation'
import { issues } from '../setup'
import type { Issue } from '../setup'

// Only the separate unpackaged lab build has this adapter. No renderer IPC for provisioning.
export function labInstaller(
  origin: string,
  profile: string,
): NonNullable<Parameters<typeof activation>[5]> {
  const nonce = process.env.SIGMA_LAB_PIPE
  const capability = process.env.SIGMA_LAB_CAPABILITY
  delete process.env.SIGMA_LAB_CAPABILITY
  delete process.env.SIGMA_LAB_PIPE
  if (
    !capability ||
    !/^[a-f0-9]{64}$/.test(capability) ||
    !nonce ||
    !/^[a-f0-9]{64}$/.test(nonce) ||
    !/^http:\/\/localhost:\d+$/.test(origin) ||
    resolve(profile) !== process.env.SIGMA_LAB_PROFILE
  )
    throw Error('Lab launcher required')
  return (
      { companyId, branchId, deviceId, licenseId, kind, deploymentMode },
      installationId,
      credential,
    ) =>
    async (step) =>
      new Promise<Issue | undefined>((done) => {
        const socket = createConnection('\\\\.\\pipe\\sigma-lab-' + nonce)
        const finish = (issue?: Issue) => {
          socket.destroy()
          done(issue)
        }
        socket.setTimeout(90000, () => finish('interrupted'))
        socket.on('error', () => finish('interrupted'))
        socket.on('connect', () =>
          socket.write(
            JSON.stringify({
              step,
              capability,
              credential,
              binding: {
                companyId,
                branchId,
                deviceId,
                licenseId,
                kind,
                deploymentMode,
                installationId,
              },
            }) + '\n',
          ),
        )
        let response = ''
        socket.on('data', (chunk) => {
          response += chunk
          if (response.length > 64) finish('failed')
        })
        socket.on('end', () =>
          finish(
            response === 'ok'
              ? undefined
              : Object.hasOwn(issues, response)
                ? (response as Issue)
                : 'failed',
          ),
        )
      })
}
