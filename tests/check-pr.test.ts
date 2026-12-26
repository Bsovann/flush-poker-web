import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { expect, onTestFinished, test } from 'vitest'

const fragments = 'changelog/fragment'
const previous = `${fragments}/existing.yml`
const patch = 'bug_fixes: ["(web) Fix scrolling."]'
const feature = 'minor_changes: ["(web) Add a button."]'

function repository() {
  const cwd = mkdtempSync(join(tmpdir(), 'flush-pr-'))
  onTestFinished(() => rmSync(cwd, { recursive: true, force: true }))
  // Avoid inherited GIT_DIR, alternate indexes, credentials, hooks and CI event variables.
  const env = { PATH: process.env.PATH, HOME: cwd, GIT_CONFIG_NOSYSTEM: '1' }
  function git(...args: string[]) {
    return execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim()
  }
  function write(path: string, text: string) {
    mkdirSync(dirname(join(cwd, path)), { recursive: true })
    writeFileSync(join(cwd, path), text)
  }
  function commit(subject: string) {
    git('add', '.')
    git('commit', '-qm', subject, '--allow-empty')
  }
  function check(status: number, args = ['base'], extra: Record<string, string> = {}) {
    const result = spawnSync(process.execPath, [resolve('scripts/check-pr.ts'), ...args], {
      cwd,
      env: { ...env, ...extra },
      encoding: 'utf8',
    })
    expect(result.status, result.stderr || result.stdout).toBe(status)
  }
  git('init', '-q', '-b', 'base')
  git('config', 'user.name', 'Test')
  git('config', 'user.email', 'test@example.invalid')
  git('config', 'core.hooksPath', '/dev/null')
  write(previous, feature)
  commit('Legacy history')
  git('switch', '-qc', 'topic')
  return { git, write, commit, check }
}

test('the message hook checks the subject and ignores the explanatory body', () => {
  const { write, check } = repository()
  const args = ['--message-file', 'message']
  for (const subject of [
    'Poker engine: Change seat IDs.\n\nExplain the migration.\n',
    'ci: enforce contributor and changelog rules before merge',
    'Hand history: Show the result of each pot, including the returned chips and the final balances.',
  ]) {
    write('message', subject)
    check(0, args)
  }
  for (const subject of [
    'Merge fake',
    ': Missing title',
    'Title: ',
    'Title:Missing space',
    'Title:  Extra space',
    ' Title: Leading space',
    'Title: Trailing space ',
  ]) {
    write('message', subject)
    check(1, args)
  }
})

test('a valid tip cannot hide an invalid earlier commit', () => {
  const { commit, check } = repository()
  commit('wip')
  commit('House rules: Explain blind order')
  check(1)
})

test('empty ranges and template-only changes cannot satisfy a runtime edit', () => {
  const { write, commit, check } = repository()
  check(0, ['base'], { GITHUB_EVENT_NAME: 'push' })
  check(1)
  write(`${fragments}/00000-template.yml`, patch)
  write('apps/web/src/styles.css', 'body { overflow: auto }')
  commit('Mobile layout: Correct scrolling')
  check(1)
  write(`${fragments}/scroll.yml`, patch)
  commit('Changelog: Describe the fix')
  check(0)
})

test('CI checks the actual pull request range and title even when the target branch advances', () => {
  const { commit, git, write, check } = repository()
  write('README.md', 'Getting started')
  commit('Local setup: Explain installation')
  const head = git('rev-parse', 'HEAD')
  git('switch', '-q', 'base')
  write('changelog/changelog.md', 'New release on base')
  commit('Release v1.0.0')
  const ci = { GITHUB_EVENT_NAME: 'pull_request', PR_BASE: git('rev-parse', 'HEAD'), PR_HEAD: head }
  check(0, [], { ...ci, PR_TITLE: 'Local setup: Explain installation.' })
  check(1, [], { ...ci, PR_TITLE: 'Quick edit' })
  check(1, [], { ...ci, PR_TITLE: 'Setup: Explain installation\nSecond line' })
  check(1, [], ci)
})

test('a breaking change requires a new major fragment even when a patch is present', () => {
  const { write, commit, check } = repository()
  write('apps/web/src/App.tsx', 'new feature')
  commit('Waiting room: Add a button')
  check(1)
  write(`${fragments}/fix.yml`, patch)
  write(`${fragments}/button.yaml`, feature)
  check(1)
  commit('Release notes: Record button changes')
  check(0)
  commit('Public API: Remove a field\n\nBREAKING CHANGE: use the replacement field')
  check(1)
  write(`${fragments}/field.yml`, 'major_changes: ["(api) Replace a field."]')
  commit('Migration guide: Explain the replacement')
  check(0)
})

test('runtime edits need a fragment unless explicitly classified as a refactor', () => {
  const { write, commit, check } = repository()
  write('packages/poker/src/hand.ts', 'renamed helper')
  commit('Refactor: Rename helper')
  check(0, ['base'], { PR_TITLE: 'REFACTOR: Rename helper' })
  check(1, ['base'], { PR_TITLE: 'Poker engine: Explain helper' })
  commit('Refactor: Replace helper\n\nBREAKING-CHANGE: use the new name')
  check(1, ['base'], { PR_TITLE: 'Refactor: Rename helper' })
})

test.each([
  [previous, patch],
  ['changelog/changelog.md', 'Edited by hand'],
  ['changelog/changelog.yml', 'releases: []'],
  [`${fragments}/bad.yml`, 'bug_fixes: ['],
  [`${fragments}/empty.yml`, 'bug_fixes: []'],
])('rejects invalid changelog edits in %s even with a valid new fragment', (file, contents) => {
  const { write, commit, check } = repository()
  write(`${fragments}/new.yml`, patch)
  write(file, contents)
  commit('Mobile layout: Correct scrolling')
  check(1)
})
