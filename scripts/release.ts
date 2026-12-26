import { readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { format, resolveConfig } from 'prettier'
import { parse, stringify } from 'yaml'
import { z } from 'zod'

const historyFile = 'changelog/changelog.yml'
const markdownFile = 'changelog/changelog.md'
const fragmentsDir = 'changelog/fragment'
const lockFile = 'package-lock.json'
const categories = ['major_changes', 'minor_changes', 'bug_fixes'] as const
const headings = ['Breaking changes', 'New features', 'Bug fixes']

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
const changes = z.strictObject({ major_changes: notes, minor_changes: notes, bug_fixes: notes })
type Changes = z.infer<typeof changes>
const hasNotes = (entry: Changes) => categories.some((key) => entry[key]?.length)
const fragment = changes.refine(hasNotes, 'Include at least one change')
const release = z
  .strictObject({
    Version: z.string().regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/),
    'Release Date': z.iso.date(),
    ...changes.shape,
  })
  .refine(hasNotes, 'Empty release')
type Release = z.infer<typeof release>

function readYaml<T>(file: string, schema: z.ZodType<T>): T {
  // The original template closes with a second YAML document marker.
  const input = readFileSync(file, 'utf8').replace(/\r?\n---\s*$/, '')
  try {
    return schema.parse(parse(input, { maxAliasCount: 0 }))
  } catch (error) {
    throw new Error(`${file}: ${error}`)
  }
}

function increment(version: string, entry: Changes) {
  const level = categories.findIndex((key) => entry[key]?.length)
  return version
    .split('.')
    .map((part, index) => {
      if (index < level) return part
      return index === level ? BigInt(part) + 1n : 0
    })
    .join('.')
}

function section(entry: Release) {
  const lines = [`## ${entry.Version} · ${entry['Release Date']}`]
  for (const [index, key] of categories.entries()) {
    const items = entry[key]
    if (items?.length) {
      lines.push(
        '',
        `### ${headings[index]}`,
        '',
        ...items.map((item) => '- ' + item.replaceAll('\n', '\n  ')),
      )
    }
  }
  return lines.join('\n')
}

async function formatted(file: string, source: string) {
  return format(source, { ...(await resolveConfig(file)), filepath: file })
}

function markdown(releases: Release[]) {
  const body = releases.map(section).join('\n\n') || 'No releases yet.'
  return formatted(markdownFile, '# Changelog\n\n' + body)
}

function manifests(current: string) {
  type Package = { version: string }
  const lock: Package & { packages: Record<string, Package> } = JSON.parse(
    readFileSync(lockFile, 'utf8'),
  )
  const files = new Map<string, Package>([[lockFile, lock]])
  const versions: Package[] = [lock]
  for (const dir of ['', 'apps/server', 'apps/web', 'packages/poker', 'packages/protocol']) {
    const path = dir ? dir + '/package.json' : 'package.json'
    const pkg: Package = JSON.parse(readFileSync(path, 'utf8'))
    if (pkg.version !== current) throw new Error(`${path} must match changelog version ${current}`)
    const locked = lock.packages[dir]
    if (lock.version !== current || locked?.version !== current) {
      throw new Error(`${lockFile} must match ${path} version ${current}`)
    }
    files.set(path, pkg)
    versions.push(pkg, locked)
  }
  return { versions, files }
}

async function main(args: string[]) {
  if (args.length && (args.length !== 1 || args[0] !== '--write')) {
    throw new Error('Usage: node scripts/release.ts [--write]')
  }
  const write = args.includes('--write')
  const { releases } = readYaml(historyFile, z.strictObject({ releases: z.array(release) }))
  const current = releases[0]?.Version ?? '0.0.0'
  const { versions, files } = manifests(current)
  for (const [index, entry] of releases.entries()) {
    const previous = releases[index + 1]?.Version ?? '0.0.0'
    if (entry.Version !== increment(previous, entry)) {
      throw new Error(`${historyFile}: invalid version sequence at ${entry.Version}`)
    }
  }
  if (readFileSync(markdownFile, 'utf8') !== (await markdown(releases))) {
    throw new Error(`${markdownFile} is out of sync with ${historyFile}`)
  }

  console.log('Current version:', current)
  const pending = readdirSync(fragmentsDir)
    .filter((name) => name !== '00000-template.yml' && /\.ya?ml$/.test(name))
    .sort()
    .map((name) => fragmentsDir + '/' + name)
  if (!pending.length) {
    if (write) throw new Error('No pending changes.')
    console.log('No pending changes.')
    return
  }

  const entries = pending.map((path) => readYaml(path, fragment))
  const combined: Changes = {}
  for (const key of categories) {
    const items = entries.flatMap((entry) => entry[key] ?? [])
    if (items.length) combined[key] = items
  }
  const next = increment(current, combined)
  const entry = {
    Version: next,
    'Release Date': new Date().toISOString().slice(0, 10),
    ...combined,
  }
  console.log('Next version:', next)
  console.log(section(entry))
  if (!write) return

  // Prepare all outputs before touching files. Only consume the validated input set.
  releases.unshift(entry)
  const outputs = new Map<string, string>()
  outputs.set(historyFile, await formatted(historyFile, stringify({ releases }, { lineWidth: 0 })))
  outputs.set(markdownFile, await markdown(releases))
  for (const pkg of versions) pkg.version = next
  for (const [path, pkg] of files) outputs.set(path, JSON.stringify(pkg, null, 2) + '\n')
  for (const [path, content] of outputs) writeFileSync(path, content)
  for (const path of pending) unlinkSync(path)
}

main(process.argv.slice(2)).catch((error: Error) => {
  console.error('Release failed:', error.message)
  process.exitCode = 1
})
