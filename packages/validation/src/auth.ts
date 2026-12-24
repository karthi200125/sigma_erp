import { z } from 'zod'
import {
  statuses,
  deploymentModes,
  type AuthContext,
  type Company,
  type Branch,
  type PublicUser,
  type CompanyMembership,
  type BranchMembership,
} from '@saree/types'
import {
  companyRoles,
  companyPermissions,
  platformRoles,
  platformPermissions,
} from '@saree/permissions'
const status = z.enum(statuses)
const name = z.string().trim().min(1)
export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9._-]+$/)
export const emailSchema = z.email().toLowerCase()
export const publicUserSchema = z.strictObject({
  id: z.uuid(),
  fullName: name,
  username: usernameSchema.nullable(),
  profileImage: name.nullable(),
  status,
}) satisfies z.ZodType<PublicUser>
export const companySchema = z.strictObject({
  id: z.uuid(),
  name,
  code: name,
  status,
}) satisfies z.ZodType<Company>
export const branchSchema = companySchema.extend({
  companyId: z.uuid(),
  deploymentMode: z.enum(deploymentModes),
  isHeadOffice: z.boolean(),
}) satisfies z.ZodType<Branch>
export const companyMembershipSchema = z.strictObject({
  id: z.uuid(),
  companyId: z.uuid(),
  userId: z.uuid(),
  status,
  joinedAt: z.iso.datetime(),
}) satisfies z.ZodType<CompanyMembership>
export const branchMembershipSchema = z.strictObject({
  companyId: z.uuid(),
  branchId: z.uuid(),
  membershipId: z.uuid(),
  status,
}) satisfies z.ZodType<BranchMembership>
export const authContextSchema = branchMembershipSchema
  .omit({ status: true })
  .extend({ userId: z.uuid() }) satisfies z.ZodType<AuthContext>
export const platformRoleSchema = z.enum(platformRoles)
export const platformPermissionSchema = z.enum(platformPermissions)
export const companyRoleTemplateSchema = z.enum(companyRoles)
export const companyPermissionSchema = z.enum(companyPermissions)
