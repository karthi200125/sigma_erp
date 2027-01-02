import { eq, sql } from 'drizzle-orm'
import * as s from '@saree/db-postgres'
import {
  initialDisplay,
  displayOptions,
  extraFields,
  type SettingsRequest,
  type Configuration,
  type ManagementResult,
  type UserAccess,
} from '@saree/api-contracts/devices'
import type { Bindings } from '../resources'
import { event, Conflict, type Tx } from '../admin/core'
import { capacity } from '../admin/capacity'
import { saveBranch } from '../admin/commands'
import { recentCheck, verifyChange } from './directory'
import type { Principal } from './store'
import { sealDetail, openDetail } from './settings-storage'
const mask = (v?: string | null) => (v ? '••••' + v.slice(-Math.min(4, v.length - 1)) : '')
const clean = (v?: string | null) => v ?? ''
const fail = (error: ManagementResult['error']): ManagementResult => ({
  state: 'management',
  error,
})
// The device transaction holds the company lock, including across concurrent platform edits.
export async function configureCompany(
  db: Tx,
  u: UserAccess,
  p: Principal,
  request: SettingsRequest,
  env: Bindings,
  derive?: s.PasswordDerivation,
): Promise<ManagementResult> {
  const { companyId, userId } = u,
    owner = u.roles.includes('COMPANY_OWNER')
  const can = (key: string) =>
    owner || (u.roles.includes('COMPANY_ADMIN') && u.permissions.includes(key))
  const { change } = request
  if (
    !['profile', 'preferences', 'branches'].some((k) => can(k + '.read')) ||
    (change && u.readOnly)
  )
    return fail('forbidden')
  const [ready] = await db
    .select({ ok: sql<boolean>`to_regclass('company_settings') is not null` })
    .from(sql`(select 1) t`)
  if (!ready?.ok) return fail('migration')
  const fresh = await recentCheck(db, u, p)
  if (!fresh) return fail('forbidden')
  const c = s.companies,
    b = s.branches,
    t = s.companySettings
  const [company] = await db.select().from(c).where(eq(c.id, companyId))
  if (
    !company ||
    company.archived ||
    company.bannedAt ||
    company.suspended ||
    company.status !== 'ACTIVE'
  )
    return fail('forbidden')
  const [settings] = await db.select().from(t).where(eq(t.companyId, companyId))
  const rows = await db
    .select({
      id: b.id,
      name: b.name,
      code: b.code,
      phone: b.phone,
      address: b.address,
      email: b.email,
      status: b.status,
      archived: b.archived,
      isHeadOffice: b.isHeadOffice,
      deploymentMode: b.deploymentMode,
      token: sql<string>`xmin::text`,
    })
    .from(b)
    .where(eq(b.companyId, companyId))
    .orderBy(b.id)
  const branches = rows.filter(
    (row) => can('branches.read') && (owner || u.branches.some((a) => a.id === row.id)),
  )
  const stage = settings?.stage ?? 0,
    paused = settings?.paused ?? false
  const version = await s.digest(
    JSON.stringify([company, settings, rows, u.membershipId, u.permissions]),
  )
  const storage = !!env.COMPANY_FILE_KEY
  const extra = extraFields.parse({
    displayName: '',
    businessType: '',
    alternate: '',
    address2: '',
    website: '',
    ...(settings?.extra as object),
  })
  if (!change) {
    let canAdd = owner
    if (owner)
      try {
        await capacity(db, companyId, 'branches')
      } catch (e) {
        if (!(e instanceof Conflict)) throw e
        canAdd = false
      }
    const data: Configuration = {
      stage,
      paused,
      version,
      storage,
      recent: fresh.ok,
      existing: !settings,
      canAdd,
      branches: branches.map(
        ({
          id,
          name,
          code,
          phone,
          address,
          email,
          status,
          archived,
          isHeadOffice,
          deploymentMode,
        }) => ({
          id,
          name,
          code,
          phone: clean(phone),
          address: clean(address),
          email: clean(email),
          status,
          archived,
          isHeadOffice,
          deploymentMode,
        }),
      ),
    }
    if (can('preferences.read'))
      data.preferences = displayOptions.parse({
        ...initialDisplay,
        ...(settings?.preferences as object),
      })
    if (can('profile.read')) {
      const {
        name,
        code,
        legalName,
        phone,
        email,
        address,
        city,
        district,
        state,
        pin,
        country,
        gstin,
        logo,
      } = company
      data.profile = {
        name,
        code,
        legalName: clean(legalName),
        phone: clean(phone),
        email: clean(email),
        address: clean(address),
        city: clean(city),
        district: clean(district),
        state: clean(state),
        pin: clean(pin),
        country: clean(country),
        gstin: owner ? mask(gstin) : '',
        pan:
          owner && settings?.pan
            ? storage
              ? mask(await openDetail(env, companyId, 'pan', settings.pan))
              : 'Protected'
            : '',
        pixels:
          storage && logo?.startsWith('v1:')
            ? await openDetail(env, companyId, 'logo', logo)
            : null,
        ...extra,
      }
    }
    return { state: 'management', configuration: data }
  }
  if (change.version !== version) return fail('conflict')
  const op = change.operation
  if ((change.advance || op.kind === 'progress') && (!owner || stage === 5))
    return fail('forbidden')
  if (
    change.advance &&
    !(
      (op.kind === 'profile' && stage === 1) ||
      (op.kind === 'preferences' && stage === 3) ||
      (op.kind === 'progress' && !op.pause)
    )
  )
    return fail('invalid')
  const failure = await verifyChange(db, u, p, fresh, change.password, derive)
  if (failure) return failure
  const update: Partial<typeof t.$inferInsert> = {}
  let target = companyId
  if (op.kind === 'profile') {
    const { pan, gstin, ...fields } = op.fields
    if (!can('profile.update') || ((pan || gstin) && !owner)) return fail('forbidden')
    if (pan && !storage) return fail('invalid')
    const filled = Object.fromEntries(Object.entries(fields).filter(([, v]) => v))
    const { displayName, alternate, address2, website, businessType, ...common } = {
      ...extra,
      ...filled,
    }
    update.extra = { displayName, alternate, address2, website, businessType }
    if (pan) update.pan = await sealDetail(env, companyId, 'pan', pan)
    if (gstin || Object.keys(common).length)
      await db
        .update(c)
        .set({ ...common, ...(gstin ? { gstin } : {}), updatedAt: new Date() })
        .where(eq(c.id, companyId))
  } else if (op.kind === 'logo') {
    if (!can('profile.update') || !storage || (company.logo && !company.logo.startsWith('v1:')))
      return fail('forbidden')
    await db
      .update(c)
      .set({
        logo: op.pixels ? await sealDetail(env, companyId, 'logo', op.pixels) : null,
        updatedAt: new Date(),
      })
      .where(eq(c.id, companyId))
  } else if (op.kind === 'preferences') {
    if (!can('preferences.update')) return fail('forbidden')
    update.preferences = op.values
  } else if (op.kind === 'progress') {
    update.paused = op.pause
  } else {
    const row = branches.find((r) => r.id === op.id)
    if (!can('branches.read') || (op.id && !row)) return fail('forbidden')
    target = op.id ?? crypto.randomUUID()
    if (op.kind === 'status') {
      if (
        !owner ||
        !row ||
        ((row.isHeadOffice || row.id === u.branchId) &&
          ['INACTIVE', 'ARCHIVED'].includes(op.status))
      )
        return fail('forbidden')
      if (row.archived !== (op.status === 'RESTORE')) return fail('invalid')
      if (row.archived && !(await slot(db, companyId))) return fail('capacity')
      await saveBranch(
        db,
        { action: 'branch.status', companyId, id: row.id, status: op.status },
        target,
      )
    } else {
      if (
        row
          ? !can('branches.update') ||
            row.archived ||
            row.deploymentMode !== op.values.deploymentMode ||
            row.code !== op.values.code
          : !owner
      )
        return fail('forbidden')
      if (rows.some((r) => r.id !== op.id && r.code.toLowerCase() === op.values.code.toLowerCase()))
        return fail('invalid')
      if (!row && !(await slot(db, companyId))) return fail('capacity')
      const v = op.values
      await saveBranch(
        db,
        {
          action: 'branch.save',
          companyId,
          id: row?.id,
          editToken: row?.token,
          branch: {
            ...v,
            isHeadOffice: row?.isHeadOffice ?? false,
            address: v.address || clean(row?.address),
            phone: v.phone || clean(row?.phone),
            email: v.email || clean(row?.email),
          },
        },
        target,
      )
    }
  }
  if (change.advance) {
    update.stage = stage + 1
    update.paused = false
  }
  if (Object.keys(update).length) {
    if (settings) await db.update(t).set(update).where(eq(t.companyId, companyId))
    else await db.insert(t).values({ companyId, paused: true, ...update })
  }
  await event(
    db,
    'settings.' + op.kind + (op.kind === 'status' ? '.' + op.status : ''),
    userId,
    target,
    'success',
    companyId,
    crypto.randomUUID(),
    change.reason,
  )
  return { state: 'management', target }
}
async function slot(db: Tx, id: string) {
  try {
    await capacity(db, id, 'branches')
    return true
  } catch (e) {
    if (e instanceof Conflict) return false
    throw e
  }
}
