import { neon } from '@neondatabase/serverless'
import { drizzle } from 'drizzle-orm/neon-http'
import * as schema from '@saree/db-postgres'
import { z } from 'zod'
export interface Bindings {
  COMPANY_FILE_KEY?: string
  RESTORE_ENABLED?: string
  RECOVERY_FILE_KEY?: string
  SYNC_ENABLED?: string
  SERVER_ENROLLMENT_ENABLED?: string
  REQUIRE_MAIN_SERVER_READY?: string
  OFFLINE_SIGNING_KEY?: string
  PASSWORD_SERVICE_ORIGIN?: string
  PASSWORD_SERVICE_KEY?: string
  DATABASE_URL?: string
  ADMIN_ORIGIN?: string
  ADMIN_MFA_KEY?: string
  ADMIN_ENROLLMENT_KEY?: string
  AUTH_MODE?: string
  DEV_COMPANY_ID?: string
  DEV_BRANCH_ID?: string
  FILES?: R2Bucket
}
export class InvalidDatabaseBinding extends Error {}
export function databaseUrl(env: Bindings) {
  const url = z.url({ protocol: /^postgres(ql)?$/ }).safeParse(env.DATABASE_URL)
  if (!url.success) throw new InvalidDatabaseBinding('Missing or invalid database configuration')
  return url.data
}
export function database(env: Bindings) {
  return drizzle(neon(databaseUrl(env)), { schema })
}
