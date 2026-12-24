import { randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'
import { eq, sql } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { z } from 'zod'
import { emailSchema, usernameSchema } from '@saree/validation'
import { platformUserRoles, users, hashPassword, verifyPassword } from '../src'
const credentials = z.object({
  ADMIN_USERNAME: usernameSchema.optional(),
  ADMIN_EMAIL: emailSchema,
  ADMIN_FULL_NAME: z.string().trim().min(1),
  ADMIN_PASSWORD: z.string().min(16).max(1024),
})
export async function bootstrap(db: NodePgDatabase, env: NodeJS.ProcessEnv) {
  const {
    ADMIN_USERNAME: username,
    ADMIN_EMAIL: email,
    ADMIN_FULL_NAME: fullName,
    ADMIN_PASSWORD: password,
  } = credentials.parse(env)
  await db.transaction(async (tx) => {
    await tx.execute(sql`lock table ${platformUserRoles} in share row exclusive mode`)
    const existing = await tx
      .select({ id: users.id, email: users.email, hash: users.passwordHash })
      .from(platformUserRoles)
      .innerJoin(users, eq(users.id, platformUserRoles.userId))
      .where(eq(platformUserRoles.roleKey, 'SUPER_ADMIN'))
      .for('update')
    if (existing.length) {
      const admin = existing.find((row) => row.email === email)
      if (!admin?.hash) throw new Error('Already bootstrapped')
      const legacy = admin.hash.match(/^scrypt\$131072\$8\$1\$([^$]+)\$([^$]+)$/)
      if (!legacy) {
        if (!(await verifyPassword(password, admin.hash))) throw new Error('Credentials differ')
        return
      }
      const previous = scryptSync(password, Buffer.from(legacy[1]!, 'base64'), 64, {
        N: 131072,
        r: 8,
        p: 1,
        maxmem: 256 * 1024 * 1024,
      })
      if (!timingSafeEqual(previous, Buffer.from(legacy[2]!, 'base64')))
        throw new Error('Credentials differ')
      await tx
        .update(users)
        .set({ passwordHash: await hashPassword(password), updatedAt: new Date() })
        .where(eq(users.id, admin.id))
      return
    }
    const now = new Date(),
      id = randomUUID()
    await tx
      .insert(users)
      .values({
        id,
        username: username ?? null,
        email,
        fullName,
        passwordHash: await hashPassword(password),
        status: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
      })
    await tx.insert(platformUserRoles).values({ userId: id, roleKey: 'SUPER_ADMIN' })
  })
}
