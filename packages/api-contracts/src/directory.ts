import { configuration, settingsRequest, displayOptions } from './settings'
export * from './settings'
import { z } from 'zod'
import { companyPermissions, usernameSchema } from '@saree/validation'
export {
  companyPermissions,
  administrative,
  effectivePermissions,
  managesUsers,
} from '@saree/validation'
const id = z.uuid(),
  ids = z.array(id).refine((a) => new Set(a).size === a.length),
  name = z.string().trim().min(1).max(120)
const rights = z
  .array(z.enum(companyPermissions))
  .max(companyPermissions.length)
  .refine((a) => new Set(a).size === a.length)
const account = {
  fullName: name,
  username: usernameSchema.max(128),
  role: z.enum(['COMPANY_ADMIN', 'EMPLOYEE']),
}
const policy = {
  branches: ids,
  devices: ids,
  allowed: rights,
  denied: rights,
  templateId: id.nullable(),
}
export const directoryChange = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('create'), ...account }),
  z.strictObject({ kind: z.literal('edit'), id, ...account }),
  z.strictObject({ kind: z.enum(['ACTIVE', 'INACTIVE', 'TEMPORARY', 'REVOKE', 'delete']), id }),
  z.strictObject({ kind: z.literal('terminate'), id, session: id }),
  z.strictObject({ kind: z.literal('access'), id, ...policy }),
  z.strictObject({ kind: z.literal('template'), id: id.optional(), name, permissions: rights }),
])
export type DirectoryChange = z.infer<typeof directoryChange>
export const management = z.strictObject({
  action: z.literal('manage'),
  settings: settingsRequest.optional(),
  details: z.boolean().optional(),
  change: z
    .strictObject({
      version: z.string().length(64),
      reason: z.string().trim().min(1).max(300),
      password: z.string().min(1).max(1024).optional(),
      operation: directoryChange,
    })
    .optional(),
})
const label = { id, name: z.string() }
export const directory = z.strictObject({
  version: z.string(),
  recent: z.boolean(),
  display: displayOptions.optional(),
  members: z.array(
    z.strictObject({
      ...label,
      ...policy,
      role: z.enum(['COMPANY_OWNER', 'COMPANY_ADMIN', 'EMPLOYEE']),
      username: z.string(),
      status: z.string(),
      base: rights,
      protected: z.boolean(),
      pending: z.boolean(),
      lastLogin: z.string().nullable().optional(),
    }),
  ),
  templates: z.array(
    z.strictObject({ ...label, permissions: rights, assigned: z.number(), protected: z.boolean() }),
  ),
  branches: z.array(z.strictObject(label)),
  devices: z.array(
    z.strictObject({ ...label, branchId: id, status: z.string(), seen: z.string().nullable() }),
  ),
  sessions: z.array(
    z.strictObject({
      id,
      member: id,
      device: z.string(),
      started: z.string().optional(),
      current: z.boolean().optional(),
      local: z.boolean().optional(),
      status: z.string().optional(),
      branch: z.string().optional(),
      used: z.string(),
      expires: z.string(),
    }),
  ),
  events: z.array(
    z.strictObject({
      id,
      actor: z.string(),
      target: z.string(),
      event: z.string(),
      branch: z.string().nullable().optional(),
      outcome: z.string().optional(),
      time: z.string(),
      reason: z.string(),
    }),
  ),
})
export type Directory = z.infer<typeof directory>
export const managementResult = z.strictObject({
  state: z.literal('management'),
  error: z
    .enum([
      'conflict',
      'password',
      'forbidden',
      'username',
      'invalid',
      'capacity',
      'limited',
      'migration',
    ])
    .optional(),
  configuration: configuration.optional(),
  data: directory.optional(),
  password: z.string().optional(),
  target: id.optional(),
  invalidate: ids.optional(),
})
export type ManagementResult = z.infer<typeof managementResult>
