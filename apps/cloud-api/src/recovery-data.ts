import { and, eq, gt, desc, count } from 'drizzle-orm'
import {
  recoveryFiles as files,
  recoveryPoints as points,
  syncJournal as journal,
  syncFeed as feed,
} from '@saree/db-postgres'
import {
  checksum,
  extendChecksum,
  attachment,
  proof,
  type Proof,
} from '@saree/api-contracts/recovery'
import { projection } from '@saree/api-contracts/sync'
import { encode64, decode64 } from '@saree/api-contracts/devices'
import { envelope, type Exchange } from '@saree/sync-core'
import { Conflict, type Tx } from './admin/core'
import type { Bindings } from './resources'
import type { Scope } from './devices/scope'
import { enabled } from './sync-policy'

export const restorationEnabled = (env: Bindings) => enabled(env) && env.RESTORE_ENABLED === 'true'
export const at = (t: typeof files | typeof points | typeof journal | typeof feed, s: Scope) =>
  and(eq(t.companyId, s.companyId), eq(t.branchId, s.branchId))
const info = (s: Scope, digest: string) =>
  ['recovery-v1', s.companyId, s.branchId, digest].join('/')
async function key(env: Bindings) {
  if (!env.RECOVERY_FILE_KEY || !env.FILES) throw new Conflict()
  return fileKey(env.RECOVERY_FILE_KEY)
}
export async function fileKey(value?: string) {
  if (!value) throw new Conflict()
  const raw = decode64(value)
  if (raw.length !== 32) throw new Conflict()
  return crypto.subtle.importKey('raw', new Uint8Array(raw), 'AES-GCM', false, [
    'encrypt',
    'decrypt',
  ])
}
async function download(env: Bindings, s: Scope, digest: string, expected: string) {
  const name = info(s, digest)
  const obj = await env.FILES?.get(name)
  if (!obj || obj.size > 262172) throw new Conflict()
  const bytes = new Uint8Array(await obj.arrayBuffer())
  const plain = new Uint8Array(
    await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: new TextEncoder().encode(name) },
      await key(env),
      bytes.slice(12),
    ),
  )
  if ((await checksum(plain)) !== expected) throw new Conflict()
  return encode64(plain)
}
export async function storeFile(db: Tx, env: Bindings, x: Exchange) {
  if (!x.file?.identity || !env.FILES) throw new Conflict()
  const { digest, identity, body } = x.file
  const data = new Uint8Array(decode64(body))
  if (data.length > 262144) throw new Conflict()
  const sum = await checksum(data)
  const name = info(x, digest),
    iv = crypto.getRandomValues(new Uint8Array(12))
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(name) },
    await key(env),
    data,
  )
  const blob = new Uint8Array(12 + ciphertext.byteLength)
  blob.set(iv)
  blob.set(new Uint8Array(ciphertext), 12)
  if (!(await env.FILES.put(name, blob, { onlyIf: { etagDoesNotMatch: '*' } })))
    await download(env, x, digest, sum)
  const [prior] = await db
    .select()
    .from(files)
    .where(and(at(files, x), eq(files.digest, digest)))
  if (prior) {
    if (prior.checksum !== sum || prior.identity !== identity) throw new Conflict()
    return
  }
  const [tail] = await db
    .select()
    .from(files)
    .where(at(files, x))
    .orderBy(desc(files.sequence))
    .limit(1)
  await db.insert(files).values({
    companyId: x.companyId,
    branchId: x.branchId,
    sequence: (tail?.sequence ?? 0) + 1,
    digest,
    checksum: sum,
    identity,
  })
}

export async function readPage(
  db: Tx,
  s: Scope,
  p: Pick<Proof, 'events' | 'changes' | 'files'>,
  offset: number,
  env?: Bindings,
) {
  if (offset < p.events) {
    const page = await db
      .select()
      .from(journal)
      .where(and(at(journal, s), gt(journal.sequence, offset)))
      .orderBy(journal.sequence)
      .limit(Math.min(16, p.events - offset))
    if (!page.length) throw new Conflict()
    return {
      events: page.map((r) => {
        const e = envelope.parse(r.body)
        if (
          e.sequence !== ++offset ||
          e.companyId !== s.companyId ||
          e.branchId !== s.branchId ||
          e.eventId !== r.eventId ||
          e.transactionId !== r.transactionId ||
          e.idempotencyKey !== r.idempotencyKey ||
          e.expectedRevision + 1 !== r.revision
        )
          throw new Conflict()
        return e
      }),
    }
  }
  offset -= p.events
  if (offset < p.changes) {
    const page = await db
      .select()
      .from(feed)
      .where(and(at(feed, s), gt(feed.sequence, offset)))
      .orderBy(feed.sequence)
      .limit(Math.min(16, p.changes - offset))
    if (!page.length) throw new Conflict()
    return {
      changes: page.map((r) => {
        const e = projection.parse(r.body)
        if (
          e.sequence !== ++offset ||
          e.companyId !== s.companyId ||
          e.branchId !== s.branchId ||
          e.key !== r.key ||
          e.revision !== r.revision
        )
          throw new Conflict()
        return e
      }),
    }
  }
  offset -= p.changes
  if (offset < p.files) {
    const [row] = await db
      .select()
      .from(files)
      .where(and(at(files, s), eq(files.sequence, offset + 1)))
    if (!row) throw new Conflict()
    const file = attachment.strip().parse(row)
    return {
      file: env ? { ...file, body: await download(env, s, file.digest, file.checksum) } : file,
    }
  }
  if (offset !== p.files) throw new Conflict()
  return {}
}
export async function sealPoint(db: Tx, x: Exchange, completed: Date) {
  const [current] = await db.select().from(points).where(at(points, x))
  if (!current || current.databaseId !== x.databaseId) throw new Conflict()
  const prev = proof.parse(current.proof)
  const [row] = await db.select({ n: count() }).from(files).where(at(files, x))
  const sizes = { events: x.checkpoint, changes: x.cursor, files: row!.n }
  if (sizes.events < prev.events || sizes.changes < prev.changes || sizes.files < prev.files)
    throw new Conflict()
  let hash = '',
    prior = ''
  if (
    sizes.events === prev.events &&
    sizes.changes === prev.changes &&
    sizes.files === prev.files
  ) {
    await db.update(points).set({ completed }).where(at(points, x))
    return
  }
  for (let i = 0; i < sizes.events + sizes.changes + sizes.files;) {
    const page = await readPage(db, x, sizes, i)
    for (const [kind, items] of Object.entries(page)) {
      for (const item of Array.isArray(items) ? items : [items]) {
        if (!item) throw new Conflict()
        const priorCount =
          kind === 'file' ? prev.files : kind === 'events' ? prev.events : prev.changes
        if (item.sequence <= priorCount) prior = await extendChecksum(prior, kind, item)
        hash = await extendChecksum(hash, kind, item)
        i++
      }
    }
  }
  if ((prior || (await checksum(new Uint8Array()))) !== prev.checksum) throw new Conflict()
  await db
    .update(points)
    .set({
      completed,
      proof: { version: 1, ...sizes, checksum: hash || (await checksum(new Uint8Array())) },
    })
    .where(at(points, x))
}
