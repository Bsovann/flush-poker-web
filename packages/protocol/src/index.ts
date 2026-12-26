export * from './table.ts'
import { z } from 'zod'

export const healthSchema = z.strictObject({
  version: z.literal(1),
  status: z.literal('ok'),
})

export type Health = z.infer<typeof healthSchema>
