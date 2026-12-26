import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, onTestFinished, test } from 'vitest'
import { parse } from 'yaml'

const workspaces = ['', 'apps/server', 'apps/web', 'packages/poker', 'packages/protocol']
const fragments = 'changelog/fragment'

function project() {
  const cwd = mkdtempSync(join(tmpdir(), 'flush-release-'))
  onTestFinished(() => rmSync(cwd, { recursive: true, force: true }))
  const write = (file: string, content: string) => writeFileSync(join(cwd, file), content)
  const read = (file: string) => readFileSync(join(cwd, file), 'utf8')

  const version = '0.0.0'
  for (const dir of workspaces) {
    mkdirSync(join(cwd, dir), { recursive: true })
    write(join(dir, 'package.json'), JSON.stringify({ version }))
  }
  const packages = Object.fromEntries(workspaces.map((dir) => [dir, { version }]))
  write('package-lock.json', JSON.stringify({ version, packages }))
  mkdirSync(join(cwd, fragments), { recursive: true })
  write(`${fragments}/00000-template.yml`, 'bug_fixes: ["(component) change detail."]')
  write('changelog/changelog.yml', 'releases: []\n')
  write('changelog/changelog.md', '# Changelog\n\nNo releases yet.\n')

  function run(...args: string[]) {
    return spawnSync(process.execPath, [resolve('scripts/release.ts'), ...args], {
      cwd,
      encoding: 'utf8',
    })
  }

  function snapshot() {
    const files = readdirSync(cwd, { recursive: true, withFileTypes: true })
    return Object.fromEntries(
      files
        .filter((f) => f.isFile())
        .map((f) => {
          const path = join(f.parentPath, f.name)
          return [path, readFileSync(path, 'utf8')]
        }),
    )
  }

  return { cwd, read, write, run, snapshot }
}

test('preview is read-only, and the highest change bumps all packages exactly once', () => {
  const { cwd, read, write, run, snapshot } = project()
  write(`${fragments}/b.yml`, '---\nmajor_changes: ["(api) Remove the old command."]\n---\n')
  write(
    `${fragments}/a.yaml`,
    'minor_changes: ["(web) Add labels."]\nbug_fixes: ["(web) Fix spacing."]',
  )
  const before = snapshot()
  const preview = run()
  expect(preview.status, preview.stderr).toBe(0)
  expect(preview.stdout).toContain('1.0.0')
  expect(snapshot()).toEqual(before)

  const release = run('--write')
  expect(release.status, release.stderr).toBe(0)
  const lock = JSON.parse(read('package-lock.json'))
  expect(lock.version).toBe('1.0.0')
  for (const dir of workspaces) {
    expect(JSON.parse(read(join(dir, 'package.json'))).version).toBe('1.0.0')
    expect(lock.packages[dir].version).toBe('1.0.0')
  }
  const markdown = read('changelog/changelog.md')
  for (const text of ['1.0.0', 'Remove the old command.', 'Add labels.', 'Fix spacing.']) {
    expect(markdown).toContain(text)
  }
  const released = snapshot()
  expect(readdirSync(join(cwd, fragments))).toEqual(['00000-template.yml'])
  expect(read(`${fragments}/00000-template.yml`)).toContain('(component) change detail.')
  expect(run().status).toBe(0)
  expect(run('--write').status).toBe(1)
  expect(snapshot()).toEqual(released)
})

test('a feature resets the patch number and keeps the previous release in both histories', () => {
  const { read, write, run } = project()
  write(`${fragments}/fix.yml`, 'bug_fixes: ["(web) Fix scrolling."]')
  write(`${fragments}/second.yml`, 'bug_fixes: ["(web) Correct the title."]')
  const patch = run('--write')
  expect(patch.status, patch.stderr).toBe(0)
  write(`${fragments}/feature.yml`, 'minor_changes: ["(web) Add focus styles."]')
  const minor = run('--write')
  expect(minor.status, minor.stderr).toBe(0)
  expect(parse(read('changelog/changelog.yml')).releases).toMatchObject([
    {
      Version: '0.1.0',
      'Release Date': expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      minor_changes: ['(web) Add focus styles.'],
    },
    { Version: '0.0.1', bug_fixes: ['(web) Fix scrolling.', '(web) Correct the title.'] },
  ])
  expect(read('changelog/changelog.md')).toMatch(/Add focus styles\.[\s\S]*Fix scrolling\./)
})

test.each([
  [`${fragments}/placeholder.yml`, 'bug_fixes: ["(component) change detail."]'],
  [`${fragments}/unknown.yml`, 'minor_change: ["Unknown category"]'],
  [`${fragments}/empty.yml`, 'major_changes: []'],
  [`${fragments}/malformed.yml`, 'bug_fixes: ['],
  ['apps/web/package.json', '{"version":"0.2.0"}'],
  ['package-lock.json', '{"version":"0.0.1","packages":{}}'],
  ['changelog/changelog.md', 'Unrecorded edits'],
])('invalid input in %s aborts before modifying files', (file, content) => {
  const { write, run, snapshot } = project()
  write(`${fragments}/a.yml`, 'bug_fixes: ["(web) Fix spacing."]')
  write(file, content)
  const before = snapshot()
  const result = run('--write')
  expect(result.status).toBe(1)
  expect(result.stderr).toMatch(/Release failed/)
  expect(snapshot()).toEqual(before)
})
