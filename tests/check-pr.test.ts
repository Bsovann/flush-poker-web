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
  write('message', 'feat(poker-engine)!: change seat IDs\n\nExplain the migration.\n')
  check(0, args)
  for (const subject of ['Merge fake', 'fix: ', 'fix: add tests.', 'docs: ' + 'a'.repeat(67)]) {
    write('message', subject)
    check(1, args)
  }
})

test('a valid tip cannot hide an invalid earlier commit', () => {
  const { commit, check } = repository()
  commit('wip')
  commit('docs: explain blind order')
  check(1)
})

test('empty ranges and template-only changes cannot satisfy a fix', () => {
  const { write, commit, check } = repository()
  check(0, ['base'], { GITHUB_EVENT_NAME: 'push' })
  check(1)
  write(`${fragments}/00000-template.yml`, patch)
  commit('fix: correct scrolling')
  check(1)
  write(`${fragments}/scroll.yml`, patch)
  commit('docs: describe the fix')
  check(0)
  check(1, ['base'], { PR_TITLE: 'fix!: change the scrolling API' })
})

test('CI checks the actual pull request range and title even when the target branch advances', () => {
  const { commit, git, write, check } = repository()
  write('README.md', 'Getting started')
  commit('docs: explain setup')
  const head = git('rev-parse', 'HEAD')
  git('switch', '-q', 'base')
  write('changelog/changelog.md', 'New release on base')
  commit('Release v1.0.0')
  const ci = { GITHUB_EVENT_NAME: 'pull_request', PR_BASE: git('rev-parse', 'HEAD'), PR_HEAD: head }
  check(0, [], { ...ci, PR_TITLE: 'docs: explain setup' })
  check(1, [], { ...ci, PR_TITLE: 'Quick edit' })
  check(1, [], { ...ci, PR_TITLE: 'feat: change behavior' })
  check(1, [], ci)
})

test('only new committed fragments count toward the highest required impact', () => {
  const { write, commit, check } = repository()
  write('apps/web/src/App.tsx', 'new feature')
  commit('feat(web): add a button')
  write(`${fragments}/fix.yml`, patch)
  commit('fix(web): correct scrolling')
  write(`${fragments}/button.yaml`, feature)
  check(1)
  commit('docs: record button changes')
  check(0)
  commit('fix: remove a field\n\nBREAKING CHANGE: use the replacement field')
  check(1)
  write(`${fragments}/field.yml`, 'major_changes: ["(api) Replace a field."]')
  commit('docs: explain migration')
  check(0)
})

test('runtime edits need a fragment unless explicitly classified as a refactor', () => {
  const { write, commit, check } = repository()
  write('packages/poker/src/hand.ts', 'renamed helper')
  commit('refactor(poker): rename helper')
  check(0, ['base'], { PR_TITLE: 'refactor(poker): rename helper' })
  check(1, ['base'], { PR_TITLE: 'docs: explain helper' })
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
  commit('fix: correct scrolling')
  check(1)
})
