export type TenantScope = Readonly<{ companyId: string; branchId: string }>
export const statuses = ['ACTIVE', 'INACTIVE'] as const
export type Status = (typeof statuses)[number]
export const deploymentModes = ['LOCAL', 'CLOUD'] as const
export type DeploymentMode = (typeof deploymentModes)[number]
export type Identity = { id: string; fullName: string; status: Status; profileImage: string | null }
export type PublicUser = Identity & { username: string | null }
export type Company = { id: string; code: string; name: string; status: Status }
export type Branch = Company & {
  companyId: string
  deploymentMode: DeploymentMode
  isHeadOffice: boolean
}
export type CompanyMembership = {
  id: string
  companyId: string
  userId: string
  status: Status
  joinedAt: string
}
export type BranchMembership = TenantScope & { membershipId: string; status: Status }
export type AuthContext = TenantScope & { userId: string; membershipId: string }
