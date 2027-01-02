import { z } from 'zod'
import { company, branch } from './admin'
const text = z.string().trim().max(160)
export const extraFields = z.strictObject({
  displayName: text,
  businessType: text,
  alternate: text,
  address2: text,
  website: z.union([z.url({ protocol: /^https?$/ }).max(300), z.literal('')]),
})
export const displayOptions = z.strictObject({
  date: z.enum(['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD']),
  numbers: z.enum(['en-IN', 'en-US', 'en-GB']),
  currency: z.enum(['symbol', 'code']),
  zone: z
    .string()
    .max(80)
    .refine((v) => {
      try {
        new Intl.DateTimeFormat('en', { timeZone: v })
        return true
      } catch {
        return false
      }
    }),
})
export type DisplayOptions = z.infer<typeof displayOptions>
export const initialDisplay: DisplayOptions = {
  date: 'DD/MM/YYYY',
  numbers: 'en-IN',
  currency: 'symbol',
  zone: 'Asia/Kolkata',
}
const logo = z
  .string()
  .length(8536)
  .regex(/^[A-Za-z0-9+/]+==$/)
const profile = company.extend(extraFields.shape)
export const settingsOperation = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('profile'),
    fields: profile
      .omit({ name: true, code: true })
      .partial()
      .extend({
        pan: z
          .string()
          .trim()
          .toUpperCase()
          .regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/)
          .optional(),
        gstin: z
          .string()
          .trim()
          .toUpperCase()
          .regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/)
          .optional(),
      }),
  }),
  z.strictObject({ kind: z.literal('logo'), pixels: logo.nullable() }),
  z.strictObject({ kind: z.literal('preferences'), values: displayOptions }),
  z.strictObject({ kind: z.literal('progress'), pause: z.boolean() }),
  z.strictObject({
    kind: z.literal('branch'),
    id: z.uuid().optional(),
    values: branch.omit({ isHeadOffice: true }),
  }),
  z.strictObject({
    kind: z.literal('status'),
    id: z.uuid(),
    status: z.enum(['ACTIVE', 'INACTIVE', 'ARCHIVED', 'RESTORE']),
  }),
])
export type SettingsOperation = z.infer<typeof settingsOperation>
export const configuration = z.strictObject({
  version: z.string().length(64),
  recent: z.boolean(),
  stage: z.int().min(0).max(5),
  paused: z.boolean(),
  existing: z.boolean(),
  storage: z.boolean(),
  profile: profile.extend({ pan: z.string(), pixels: logo.nullable() }).optional(),
  preferences: displayOptions.optional(),
  branches: z.array(branch.extend({ id: z.uuid(), status: z.string(), archived: z.boolean() })),
  canAdd: z.boolean(),
})
export type Configuration = z.infer<typeof configuration>
export const settingsRequest = z.strictObject({
  change: z
    .strictObject({
      version: z.string().length(64),
      password: z.string().min(1).max(1024).optional(),
      reason: z.string().trim().min(1).max(300),
      operation: settingsOperation,
      advance: z.boolean().optional(),
    })
    .optional(),
})
export type SettingsRequest = z.infer<typeof settingsRequest>
