import { networkInterfaces } from 'node:os'
import { isIPv4 } from 'node:net'
import { createHash, createPublicKey, sign, verify, type KeyObject } from 'node:crypto'
import type { TLSSocket } from 'node:tls'
import { type SignedLicense, verifyTicket } from '@saree/api-contracts/devices'
import { z } from 'zod'
export { WebSocket, WebSocketServer } from 'ws'
export * from './mdns'
export * from './client'

export const lanPort = 3199
export const lanPath = '/api/v1/lan'
export type Access = {
  scope: string
  keys: Record<string, string>
  ticket: SignedLicense
  now: number
}
export const revision = z.int().nonnegative()
export function localIPv4(address: string) {
  return isIPv4(address) && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address)
}
export function interfaces() {
  return Object.entries(networkInterfaces())
    .flatMap(([name, list]) => (list ?? []).map((i) => ({ ...i, name })))
    .filter((i) => !i.internal && i.family === 'IPv4' && localIPv4(i.address))
}
export function sameSubnet(ip: string, local: string, mask: string) {
  if (!localIPv4(ip) || !localIPv4(local) || !isIPv4(mask) || mask === '0.0.0.0') return false
  const n = (s: string) => s.split('.').reduce((v, b) => v * 256 + Number(b), 0) >>> 0
  return (
    (n(ip) & n(mask)) === (n(local) & n(mask)) &&
    (n(ip) & ~n(mask)) !== ~n(mask) &&
    (n(ip) & ~n(mask)) !== 0
  )
}
export function reachable(ip: string) {
  return interfaces().some((i) => sameSubnet(ip, i.address, i.netmask) && i.address !== ip)
}
export const pin = (raw: Buffer) => createHash('sha256').update(raw).digest('base64')
export function publicKey(key: KeyObject) {
  return Buffer.from(createPublicKey(key).export({ format: 'jwk' }).x!, 'base64url').toString(
    'base64',
  )
}
// TLS exporter values bind each proof to this exact handshake, even on reconnect.
const channel = (socket: TLSSocket) =>
  socket.exportKeyingMaterial(32, 'EXPORTER-Sigma-LAN-v1', Buffer.alloc(0))
export const prove = (socket: TLSSocket, key: KeyObject) =>
  sign(null, channel(socket), key).toString('base64')
export async function authenticate(
  socket: TLSSocket,
  access: Access,
  ticket: unknown,
  proof: string,
) {
  const client = await verifyTicket(ticket, access.keys, access.scope, 'DESKTOP', access.now)
  const key = createPublicKey({
    format: 'jwk',
    key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(client.key, 'base64').toString('base64url') },
  })
  if (!verify(null, channel(socket), key, Buffer.from(proof, 'base64'))) throw Error('LAN_DENIED')
  return client
}
