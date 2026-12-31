import type { TLSSocket } from 'node:tls'
import { X509Certificate, type KeyObject } from 'node:crypto'
import { get, request } from 'node:https'
import { verifyTicket, signedLicense } from '@saree/api-contracts/devices'
import { z } from 'zod'
import { WebSocket, lanPort, lanPath, pin, prove, revision, publicKey, type Access } from './index'
export type Link = {
  fingerprint: string
  socket: WebSocket
  revision: number
  read: () => Promise<number>
  user?: (body: unknown) => Promise<unknown>
  watch: (fn: (revision: number) => void) => void
}
export async function pair(
  ip: string,
  access: Access,
  key: KeyObject,
  expected?: string,
): Promise<Link> {
  const client = await verifyTicket(access.ticket, access.keys, access.scope, 'DESKTOP', access.now)
  if (client.key !== publicKey(key)) throw Error('LAN_DENIED')
  const start = performance.now()
  return new Promise<Link>((resolve, reject) => {
    // Discovery has no CA. Treat the socket as hostile until the cloud signature
    // authorizes the exact TLS certificate. No client ticket or proof before that.
    const ws = new WebSocket('wss://' + ip + ':' + lanPort + lanPath, {
      rejectUnauthorized: false,
      minVersion: 'TLSv1.3',
      handshakeTimeout: 3500,
      followRedirects: false,
      perMessageDeflate: false,
      maxPayload: 4096,
    })
    let tls: TLSSocket | undefined,
      fingerprint = '',
      expires = client.expiresAt,
      phase = 'hello',
      last = start
    let update: ((revision: number) => void) | undefined,
      pending = false,
      dirty = false
    function fail(error = 'UNAVAILABLE') {
      clearInterval(timer)
      ws.terminate()
      reject(Error(error))
    }
    const timer = setInterval(() => {
      if (
        Date.now() >= expires ||
        access.now + performance.now() - start >= expires ||
        performance.now() - last > (phase === 'connected' ? 10000 : 5000)
      )
        fail()
    }, 500)
    ws.on('upgrade', (res) => {
      tls = res.socket as TLSSocket
    })
    ws.on('error', () => fail())
    ws.on('close', () => {
      clearInterval(timer)
      reject(Error(fingerprint ? 'LAN_DENIED' : 'UNAVAILABLE'))
    })
    function refresh() {
      if (pending) {
        dirty = true
        return
      }
      pending = true
      ws.send('refresh')
    }
    ws.on('message', async (raw, binary) => {
      try {
        if (binary || !tls || ws.readyState !== WebSocket.OPEN) throw Error()
        const text = raw.toString()
        if (phase === 'hello') {
          phase = 'verifying'
          const { ticket } = z.strictObject({ ticket: signedLicense }).parse(JSON.parse(text))
          const server = await verifyTicket(ticket, access.keys, access.scope, 'SERVER', access.now)
          fingerprint = pin(tls.getPeerCertificate().raw)
          if (server.key !== fingerprint || (expected && expected !== fingerprint)) throw Error()
          expires = Math.min(expires, server.expiresAt)
          if (ws.readyState !== WebSocket.OPEN || Date.now() >= expires) throw Error()
          phase = 'pairing'
          ws.send(JSON.stringify({ ticket: access.ticket, proof: prove(tls, key) }))
          return
        }
        if (phase === 'connected' && text === 'alive') {
          last = performance.now()
          return
        }
        if (phase === 'connected' && text === 'changed') {
          refresh()
          return
        }
        if (phase !== 'pairing' && phase !== 'connected') throw Error()
        const result = z
          .strictObject({
            revision,
            token: z
              .string()
              .regex(/^[a-f0-9]{64}$/)
              .optional(),
          })
          .parse(JSON.parse(text))
        last = performance.now()
        pending = false
        if (phase === 'pairing') {
          if (!result.token) throw Error()
          const ca = new X509Certificate(tls.getPeerCertificate().raw).toString()
          const bearer = 'Bearer ' + result.token
          phase = 'connected'
          const link: Link = {
            socket: ws,
            fingerprint,
            revision: result.revision,
            async user(body) {
              if (ws.readyState !== WebSocket.OPEN) throw Error('DISCONNECTED')
              return new Promise<unknown>((done, failed) => {
                const req = request(
                  {
                    hostname: ip,
                    port: lanPort,
                    path: lanPath + '/user',
                    method: 'POST',
                    headers: { authorization: bearer, 'Content-Type': 'application/json' },
                    agent: false,
                    ca,
                    minVersion: 'TLSv1.3',
                    rejectUnauthorized: true,
                    checkServerIdentity: (_, cert) =>
                      pin(cert.raw) === fingerprint ? undefined : Error('LAN_DENIED'),
                    signal: AbortSignal.timeout(30000),
                  },
                  (res) => {
                    let data = ''
                    res.setEncoding('utf8')
                    res.on('data', (chunk) => {
                      data += chunk
                      if (data.length > 131072) res.destroy(Error('INVALID_RESPONSE'))
                    })
                    res.on('error', failed)
                    res.on('end', () => {
                      try {
                        if (res.statusCode !== 200 || ws.readyState !== WebSocket.OPEN)
                          throw Error()
                        done(JSON.parse(data))
                      } catch {
                        failed(Error('LAN_DENIED'))
                      }
                    })
                  },
                )
                req.on('error', failed)
                req.end(JSON.stringify(body))
              })
            },
            async read() {
              if (ws.readyState !== WebSocket.OPEN) throw Error('DISCONNECTED')
              return new Promise<number>((resolveRead, rejectRead) => {
                get(
                  {
                    hostname: ip,
                    port: lanPort,
                    path: lanPath + '/revision',
                    headers: { authorization: bearer },
                    agent: false,
                    ca,
                    minVersion: 'TLSv1.3',
                    rejectUnauthorized: true,
                    checkServerIdentity: (_, cert) =>
                      pin(cert.raw) === fingerprint ? undefined : Error('LAN_DENIED'),
                    signal: AbortSignal.timeout(4000),
                  },
                  (res) => {
                    let body = ''
                    res.on('data', (part) => {
                      body += part
                      if (body.length > 512) res.destroy(Error('INVALID_RESPONSE'))
                    })
                    res.on('error', rejectRead)
                    res.on('end', () => {
                      try {
                        if (res.statusCode !== 200 || ws.readyState !== WebSocket.OPEN)
                          throw Error('LAN_DENIED')
                        resolveRead(z.strictObject({ revision }).parse(JSON.parse(body)).revision)
                      } catch {
                        rejectRead(Error('LAN_DENIED'))
                      }
                    })
                  },
                ).on('error', rejectRead)
              })
            },
            watch(fn) {
              update = fn
              refresh()
            },
          }
          resolve(link)
        } else update?.(result.revision)
        if (dirty) {
          dirty = false
          refresh()
        }
      } catch {
        fail('LAN_DENIED')
      }
    })
  })
}
