import { randomUUID } from 'node:crypto'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import {
  platformPermissions,
  platformRoles,
  platformGrants,
  companyPermissions,
  templates,
} from '@saree/permissions'
import * as schema from '../src'
export async function seed(db: NodePgDatabase, companyId?: string) {
  await db.transaction(async (tx) => {
    await tx
      .insert(schema.platformRoles)
      .values(platformRoles.map((key) => ({ key })))
      .onConflictDoNothing()
    await tx
      .insert(schema.platformPermissions)
      .values(platformPermissions.map((key) => ({ key })))
      .onConflictDoNothing()
    await tx.insert(schema.platformRolePermissions).values(platformGrants).onConflictDoNothing()
    await tx
      .insert(schema.permissions)
      .values(companyPermissions.map((key) => ({ key })))
      .onConflictDoNothing()
    if (!companyId) return
    for (const template of templates) {
      const id = randomUUID()
      const inserted = await tx
        .insert(schema.roles)
        .values({ id, companyId, key: template.key })
        .onConflictDoNothing({ target: [schema.roles.companyId, schema.roles.key] })
        .returning({ id: schema.roles.id })
      if (inserted.length && template.permissions.length)
        await tx
          .insert(schema.rolePermissions)
          .values(
            template.permissions.map((permissionKey) => ({ companyId, roleId: id, permissionKey })),
          )
    }
  })
}
