import { randomUUID } from 'node:crypto'
import { permissions, rolePermissions, roles } from '@saree/db-sqlite'
import { companyPermissions, templates } from '@saree/permissions'
import type { openStorage } from './storage'
// Company settings are online-only and never delegated through SQLite.
export const localKeys = companyPermissions.filter((k) => !/^(profile|preferences)\./.test(k))
export function seed(db: ReturnType<typeof openStorage>['db'], companyId?: string) {
  db.transaction((tx) => {
    tx.insert(permissions)
      .values(localKeys.map((key) => ({ key })))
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
            template.permissions
              .filter((k) => localKeys.includes(k))
              .map((permissionKey) => ({ companyId, roleId: id, permissionKey })),
          )
          .run()
    }
  })
}
