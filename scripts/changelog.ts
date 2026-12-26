import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { z } from 'zod'

export const categories = ['major_changes', 'minor_changes', 'bug_fixes'] as const

const notes = z
  .array(
    z
      .string()
      .trim()
      .min(1)
      .refine(
        (note) => note !== '(component) change detail.',
        'Replace the template text with a real change',
      ),
  )
  .optional()
const changes = z.strictObject({
  major_changes: notes,
  minor_changes: notes,
  bug_fixes: notes,
})
export type Changes = z.infer<typeof changes>

// Higher numbers take precedence when several fragments ship together.
export function impact(entry: Changes) {
  const index = categories.findIndex((key) => entry[key]?.length)
  return index < 0 ? 0 : categories.length - index
}

const hasNotes = (entry: Changes) => impact(entry) > 0
const fragment = changes.refine(hasNotes, 'Include at least one change')

const release = z
  .strictObject({
    Version: z.string().regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/),
    'Release Date': z.iso.date(),
    ...changes.shape,
  })
  .refine(hasNotes, 'Empty release')
export type Release = z.infer<typeof release>

function readYaml<T>(file: string, schema: z.ZodType<T>, source = readFileSync(file, 'utf8')): T {
  // The original template closes with a second YAML document marker.
  const input = source.replace(/\r?\n---\s*$/, '')
  try {
    return schema.parse(parse(input, { maxAliasCount: 0 }))
  } catch (error) {
    throw new Error(`${file}: ${error}`)
  }
}

export function parseFragment(file: string, source?: string) {
  return readYaml(file, fragment, source)
}

export function readHistory(file: string) {
  return readYaml(file, z.strictObject({ releases: z.array(release) }))
}
