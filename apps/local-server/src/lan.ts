import { createServer } from 'node:https'
import { once } from 'node:events'
import { X509Certificate, randomBytes, generateKeyPairSync } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import forge from 'node-forge'
import { Hono } from 'hono'
import { z } from 'zod'
import { lanDigest, signedLicense, verifyTicket } from '@saree/api-contracts/devices'
import {
  WebSocketServer,
  WebSocket,
  authenticate,
  pin,
  lanPort,
  lanPath,
  advertise,
  interfaces,
  sameSubnet,
} from '@saree/lan'
import { seal, unseal, publish } from './artifacts'
import type { Authority } from './authority'

export function certificate() {
  const keys = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
  })
  const cert = forge.pki.createCertificate()
  cert.publicKey = forge.pki.publicKeyFromPem(keys.publicKey)
  cert.serialNumber = '01' + randomBytes(15).toString('hex')
  cert.validity.notBefore = new Date(Date.now() - 60000)
  cert.validity.notAfter = new Date(Date.now() + 365 * 86400000)
  const subject = [{ name: 'commonName', value: 'Sigma ERP Main Server' }]
  cert.setSubject(subject)
  cert.setIssuer(subject)
  cert.sign(forge.pki.privateKeyFromPem(keys.privateKey), forge.md.sha256.create())
  return { key: keys.privateKey, cert: forge.pki.certificateToPem(cert) }
}
export function lanIdentity(root: string, key: Buffer, device: string) {
  const file = join(root, 'lan.enc')
  try {
    if (!existsSync(file)) {
      const payload = Buffer.from(JSON.stringify(certificate()))
      try {
        publish(file, seal(key, 'provisioning', 'lan:' + device, payload))
      } finally {
        payload.fill(0)
      }
    }
    const plain = unseal(key, 'provisioning', 'lan:' + device, readFileSync(file))
    try {
      const tls = z
        .strictObject({ key: z.string(), cert: z.string() })
        .parse(JSON.parse(plain.toString()))
      return { ...tls, fingerprint: pin(new X509Certificate(tls.cert).raw) }
    } finally {
      plain.fill(0)
    }
  } finally {
    key.fill(0)
  }
}

const hello = z.strictObject({ ticket: signedLicense, proof: z.base64().length(88) })
type TLS = ReturnType<typeof certificate>
export type PeerLogin = (peer: string, expires: number, body: unknown) => Promise<unknown>
export async function listenLan(
  authority: Authority,
  tls: TLS,
  denied: (peer: string) => boolean,
  address: string,
  mask: string,
  isolated = false,
  login?: PeerLogin,
) {
  if (
    isolated
      ? address !== '127.0.0.1'
      : !interfaces().some((i) => i.address === address && i.netmask === mask)
  )
    throw Error('PRIVATE_INTERFACE_REQUIRED')
  const fingerprint = pin(new X509Certificate(tls.cert).raw)
  const app = new Hono()
  const statePath = lanPath + '/revision'
  const userPath = lanPath + '/user'
  app.use('*', async (c) => {
    c.header('Cache-Control', 'no-store')
    const token = /^Bearer ([a-f0-9]{64})$/.exec(c.req.header('authorization') ?? '')?.[1]
    const match =
      token &&
      [...clients].find(([, p]) => p.token === token && p.address === c.req.header('x-peer'))
    if (!match) return c.json({ code: 'PAIRING_REQUIRED' }, 401)
    const [socket, peer] = match
    const a = await access().catch(() => null)
    if (
      !a ||
      socket.readyState !== WebSocket.OPEN ||
      !clients.has(socket) ||
      denied(peer.peer) ||
      peer.expiresAt <= a.now
    )
      return c.json({ code: 'FORBIDDEN' }, 403)
    if (c.req.path === userPath && login) {
      const result = await login(peer.peer, peer.expiresAt, await c.req.json())
      const after = await access().catch(() => null)
      if (
        !after ||
        !clients.has(socket) ||
        socket.readyState !== WebSocket.OPEN ||
        denied(peer.peer) ||
        peer.expiresAt <= after.now
      )
        return c.json({ code: 'FORBIDDEN' }, 403)
      return c.json({ result })
    }
    return c.json({ revision: sequence.get() })
  })
  // Only expose session-bound routes. Never mount the loopback management API here.
  const server = createServer(
    { ...tls, minVersion: 'TLSv1.3', handshakeTimeout: 4000 },
    async (req, res) => {
      const user =
        login &&
        req.method === 'POST' &&
        req.url === userPath &&
        req.headers['content-type'] === 'application/json'
      if (
        (!user && (req.method !== 'GET' || req.url !== statePath)) ||
        req.headers.origin ||
        req.headers['sec-fetch-site']
      ) {
        res.writeHead(403).end()
        return
      }
      let body = ''
      if (user) {
        try {
          req.setEncoding('utf8')
          for await (const part of req) {
            body += part
            if (body.length > 16384) {
              res.writeHead(413).end()
              return
            }
          }
          JSON.parse(body)
        } catch {
          res.writeHead(400).end()
          return
        }
      }
      void Promise.resolve(
        app.request('https://localhost' + (user ? userPath : statePath), {
          ...(user ? { method: 'POST', body } : {}),
          headers: {
            authorization: req.headers.authorization ?? '',
            'x-peer': req.socket.remoteAddress ?? '',
          },
        }),
      )
        .then(async (r) => {
          res
            .writeHead(r.status, {
              'Content-Type': 'application/json',
              'Cache-Control': 'no-store',
            })
            .end(await r.text())
        })
        .catch(() => res.destroy())
    },
  )
  server.maxConnections = 128
  server.headersTimeout = 5000
  const wss = new WebSocketServer({ noServer: true, maxPayload: 8192, perMessageDeflate: false })
  async function access() {
    const a = await authority.current()
    if (!a?.lan) throw Error('DENIED')
    const scope = await lanDigest(a.binding.companyId, a.binding.branchId, a.binding.deviceId)
    const t = await verifyTicket(a.lan, a.keys, scope, 'SERVER', a.now)
    if (t.key !== fingerprint) throw Error('DENIED')
    return { scope, keys: a.keys, ticket: a.lan, now: a.now }
  }
  const sequence = authority.storage.db.$client
    .prepare(
      'SELECT max(coalesce((select max(sequence) from local_outbox),0),coalesce((select max(sequence) from recovered_events),0))+coalesce((select max(sequence) from sync_inbox),0)+coalesce((select revision from sync_checkpoint limit 1),0) AS revision',
    )
    .pluck()
  const clients = new Map<
    WebSocket,
    { peer: string; expiresAt: number; token: string; address: string }
  >()
  const drop = (s: WebSocket) => {
    clients.delete(s)
    s.terminate()
  }
  server.on('upgrade', (req, socket, head) => {
    const remote = req.socket.remoteAddress ?? ''
    if (
      req.url !== lanPath ||
      req.headers.origin ||
      req.headers['sec-fetch-site'] ||
      (isolated ? remote !== address : !sameSubnet(remote, address, mask))
    )
      return socket.destroy()
    wss.handleUpgrade(req, socket, head, (s) => {
      const timeout = setTimeout(() => drop(s), 5500)
      s.on('error', () => drop(s))
      s.on('close', () => {
        clearTimeout(timeout)
        clients.delete(s)
      })
      let busy = false
      s.on('message', async (raw, binary) => {
        if (binary || busy) return drop(s)
        busy = true
        try {
          const a = await access()
          const peer = clients.get(s)
          if (!peer) {
            const { ticket, proof } = hello.parse(JSON.parse(raw.toString()))
            const client = await authenticate(
              req.socket as import('node:tls').TLSSocket,
              a,
              ticket,
              proof,
            )
            if (denied(client.peer) || s.readyState !== WebSocket.OPEN) throw Error()
            clients.set(s, { ...client, token: randomBytes(32).toString('hex'), address: remote })
            clearTimeout(timeout)
          } else if (raw.toString() !== 'refresh' || denied(peer.peer) || peer.expiresAt <= a.now)
            throw Error()
          s.send(
            JSON.stringify({
              revision: sequence.get(),
              ...(!peer ? { token: clients.get(s)!.token } : {}),
            }),
          )
        } catch {
          drop(s)
        } finally {
          busy = false
        }
      })
      void access()
        .then((a) => s.send(JSON.stringify({ ticket: a.ticket })))
        .catch(() => drop(s))
    })
  })
  async function notify(message: string) {
    const a = await access().catch(() => null)
    for (const [s, peer] of clients) {
      if (!a || peer.expiresAt <= a.now || denied(peer.peer) || s.bufferedAmount > 16384) drop(s)
      else if (s.readyState === WebSocket.OPEN) s.send(message)
    }
  }
  let batch: ReturnType<typeof setTimeout> | undefined
  const off = authority.subscribe(() => {
    if (!clients.size || batch) return
    batch = setTimeout(() => {
      batch = undefined
      void notify('changed')
    }, 12)
  })
  const heartbeat = setInterval(() => {
    if (clients.size) void notify('alive')
  }, 3000)
  function close() {
    off()
    clearTimeout(batch)
    clearInterval(heartbeat)
    for (const s of wss.clients) drop(s)
    wss.close()
    server.close()
    server.closeAllConnections()
  }
  try {
    server.listen(lanPort, address)
    await once(server, 'listening')
    return close
  } catch (error) {
    close()
    throw error
  }
}

export function publishLan(
  authority: Authority,
  tls: TLS,
  denied: (peer: string) => boolean,
  approved: string[],
  login?: PeerLogin,
) {
  const running = new Map<string, () => void>()
  let stopped = false,
    busy = false
  async function update() {
    if (busy || stopped) return
    busy = true
    try {
      const active = (await authority.current())?.lan
        ? interfaces().filter((i) => approved.includes(i.name))
        : []
      for (const [ip, close] of running)
        if (!active.some((i) => i.address === ip)) {
          close()
          running.delete(ip)
        }
      for (const i of active)
        if (!running.has(i.address) && !stopped) {
          const stop = await listenLan(authority, tls, denied, i.address, i.netmask, false, login)
          if (stopped) {
            stop()
            return
          }
          const goodbye = advertise(i.address)
          running.set(i.address, () => {
            goodbye()
            stop()
          })
        }
    } catch {
      /* Retry when network conditions change. */
    } finally {
      busy = false
    }
  }
  void update()
  const poll = setInterval(() => void update(), 5000)
  return () => {
    stopped = true
    clearInterval(poll)
    for (const close of running.values()) close()
  }
}
