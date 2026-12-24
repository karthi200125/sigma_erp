import { randomUUID } from 'node:crypto'
import { permissions, rolePermissions, roles } from '@saree/db-sqlite'
import { companyPermissions, templates } from '@saree/permissions'
import type { openStorage } from './storage'
export function seed(db: ReturnType<typeof openStorage>['db'], companyId?: string) {
  db.transaction((tx) => {
    tx.insert(permissions)
      .values(companyPermissions.map((key) => ({ key })))
      .onConflictDoNothing()
      .run()
    if (!companyId) return
    for (const template of templates) {
      const id = randomUUID()
      const result = tx
        .insert(roles)
        .values({ id, companyId, key: template.key })
        .onConflictDoNothing({ target: [roles.companyId, roles.key] })
        .run()
      if (result.changes && template.permissions.length)
        tx.insert(rolePermissions)
          .values(
            template.permissions.map((permissionKey) => ({ companyId, roleId: id, permissionKey })),
          )
          .run()
    }
  })
}
