import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { it, expect } from 'vitest'
import * as s from '@saree/db-sqlite'
import { localKeys } from './seed'
import { companyRoles } from '@saree/permissions'
import { openStorage } from './storage'
import { seed } from './seed'

it('migrates twice and enforces scoped memberships and grants', () => {
  const dir = mkdtempSync(join(tmpdir(), 'identity-'))
  openStorage(dir).close()
  const { db, close } = openStorage(dir)
  try {
    const now = new Date()
    const audit = { createdAt: now, updatedAt: now, status: 'ACTIVE' as const }
    const userId = randomUUID(),
      companyId = randomUUID(),
      other = randomUUID(),
      membershipId = randomUUID()
    const user = { id: userId, fullName: 'Test', ...audit }
    db.insert(s.users).values(user).run()
    expect(() => db.insert(s.users).values(user).run()).toThrow(/unique/i)
    for (const id of [companyId, other]) {
      db.insert(s.companies)
        .values({ id, name: 'Test', code: id, ...audit })
        .run()
      seed(db, id)
      seed(db, id)
    }
    expect(db.select().from(s.roles).all()).toHaveLength(companyRoles.length * 2)
    expect(db.select().from(s.rolePermissions).all()).toHaveLength(localKeys.length * 2)
    const branch = {
      companyId,
      code: 'HQ',
      name: 'Office',
      deploymentMode: 'LOCAL' as const,
      isHeadOffice: true,
      ...audit,
    }
    const branchId = randomUUID(),
      foreign = randomUUID()
    db.insert(s.branches)
      .values([
        { ...branch, id: branchId },
        { ...branch, id: foreign, companyId: other },
      ])
      .run()
    expect(() =>
      db
        .insert(s.branches)
        .values({ ...branch, id: randomUUID() })
        .run(),
    ).toThrow(/unique/i)
    const member = { companyId, id: membershipId, userId, joinedAt: now, ...audit }
    db.insert(s.companyMemberships)
      .values([member, { ...member, id: randomUUID(), companyId: other }])
      .run()
    expect(() =>
      db
        .insert(s.companyMemberships)
        .values({ ...member, id: randomUUID() })
        .run(),
    ).toThrow(/unique/i)
    const assignment = { companyId, membershipId, branchId, ...audit }
    db.insert(s.branchMemberships).values(assignment).run()
    for (const scope of [companyId, other])
      expect(() =>
        db
          .insert(s.branchMemberships)
          .values({ ...assignment, companyId: scope, branchId: foreign })
          .run(),
      ).toThrow(/foreign key/i)
    const roles = db.select().from(s.roles).all()
    const roleId = roles.find((r) => r.companyId === companyId && r.key === 'COMPANY_OWNER')!.id
    const foreignRole = roles.find((r) => r.companyId === other)!.id
    const visible = (id: string, company: string, branch: string) =>
      db
        .select()
        .from(s.branches)
        .where(s.authorizedBranch(id, { companyId: company, branchId: branch }, 'branches.read'))
        .all()
    expect(visible(userId, companyId, branchId)).toHaveLength(0)
    db.insert(s.membershipRoles).values({ companyId, membershipId, roleId }).run()
    expect(visible(userId, companyId, branchId)).toHaveLength(1)
    expect(visible(randomUUID(), companyId, branchId)).toHaveLength(0)
    expect(visible(userId, other, foreign)).toHaveLength(0)
    expect(visible(userId, companyId, foreign)).toHaveLength(0)
    db.update(s.branchMemberships).set({ status: 'INACTIVE' }).run()
    expect(visible(userId, companyId, branchId)).toHaveLength(0)
    expect(() =>
      db.insert(s.membershipRoles).values({ companyId, membershipId, roleId: foreignRole }).run(),
    ).toThrow(/foreign key/i)
    expect(() =>
      db
        .insert(s.rolePermissions)
        .values({ companyId, roleId: foreignRole, permissionKey: 'roles.manage' })
        .run(),
    ).toThrow(/foreign key/i)
    expect(() =>
      db
        .insert(s.rolePermissions)
        .values({ companyId, roleId, permissionKey: 'companies.create' })
        .run(),
    ).toThrow(/foreign key/i)
    expect(db.$client.pragma('foreign_key_check')).toEqual([])
    expect(
      db.$client
        .prepare("select name from sqlite_master where name like 'platform_%' or name='sessions'")
        .all(),
    ).toEqual([])
  } finally {
    close()
    rmSync(dir, { recursive: true, force: true })
  }
})
