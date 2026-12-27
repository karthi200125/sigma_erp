import { createServer } from 'node:http'
import { pbkdf2 } from 'node:crypto'
import { promisify } from 'node:util'
import { Buffer } from 'node:buffer'
import process from 'node:process'

const derive = promisify(pbkdf2)
const raw = Buffer.from(process.env.PASSWORD_SERVICE_KEY ?? '', 'base64')
if (raw.length !== 32 || raw.toString('base64') !== process.env.PASSWORD_SERVICE_KEY)
  throw new Error('Invalid password service configuration')
const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt', 'encrypt'])
const calculate = (password, salt) => derive(password, salt, 600000, 32, 'sha256')
// Fail startup if the hosted Node runtime cannot reproduce the original format.
const check = await calculate('sigma-erp-compatibility-🧵', '0123456789abcdef0123456789abcdef')
if (check.toString('hex') !== 'bbd3c62f4da00449220119ae1a572444e91bad2a703c583c37d09ea7b79c9b43')
  throw new Error('Password compatibility check failed')

const seen = new Map()
let busy = 0
export const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  const end = (status, body = '') => {
    res.writeHead(status)
    res.end(body)
  }
  if (req.method === 'GET' && req.url === '/health') return end(200, 'pbkdf2-sha256-600000-ok')
  if (req.method !== 'POST' || req.url !== '/derive') return end(404)
  const size = Number(req.headers['content-length'])
  if (
    req.headers['content-type'] !== 'application/octet-stream' ||
    !Number.isInteger(size) ||
    size < 29 ||
    size > 8192
  )
    return end(400)
  try {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const data = Buffer.concat(chunks)
    const nonce = data.subarray(0, 12)
    const payload = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: nonce, additionalData: Buffer.from('sigma.derive.v1') },
      key,
      data.subarray(12),
    )
    const { password, salt, time } = JSON.parse(new TextDecoder().decode(payload))
    const now = Date.now()
    if (
      typeof password !== 'string' ||
      password.length > 1024 ||
      typeof salt !== 'string' ||
      !/^[a-f0-9]{32}$/.test(salt) ||
      !Number.isSafeInteger(time) ||
      Math.abs(time - now) > 90000
    )
      return end(400)
    for (const [id, expires] of seen) if (expires < now) seen.delete(id)
    const id = nonce.toString('hex')
    if (seen.has(id)) return end(409)
    if (busy >= 4 || seen.size >= 4096) return end(503)
    seen.set(id, time + 90000)
    busy++
    try {
      const bits = await calculate(password, salt)
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const encrypted = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: nonce },
        key,
        bits,
      )
      res.setHeader('Content-Type', 'application/octet-stream')
      return end(200, Buffer.concat([iv, new Uint8Array(encrypted)]))
    } finally {
      busy--
    }
  } catch {
    return end(403)
  }
})
server.requestTimeout = 10000
server.headersTimeout = 10000
server.listen(
  Number(process.env.PORT || 10000),
  process.env.PORT === '0' ? '127.0.0.1' : '0.0.0.0',
  () => console.log('Password service ready'),
)
