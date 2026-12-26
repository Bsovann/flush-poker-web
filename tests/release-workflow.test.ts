import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test } from 'vitest'
import { parse } from 'yaml'

const workflow = parse(readFileSync('.github/workflows/release.yml', 'utf8'))

test('Release listens for closed PRs targeting master and manual dispatches', () => {
  expect(workflow.on).toEqual({
    pull_request: { branches: ['master'], types: ['closed'] },
    workflow_dispatch: null,
  })
  expect(workflow.jobs.release.needs).toBe('approval')
  expect(workflow.jobs.approval.permissions).toEqual({ 'pull-requests': 'read' })
})

const vote = (state: string, id = 1, submitted_at = '2026-05-01T12:00:00Z') => ({
  user: { id },
  state,
  submitted_at,
})
const approval = vote('APPROVED')

// Run the workflow's Bash and jq with paginated API fixtures, never a live token.
const localToolsMissing = !process.env.CI && spawnSync('bash', ['-c', 'jq --version']).status !== 0
test.skipIf(localToolsMissing).each([
  { scenario: 'no reviews', pages: [[]], approved: false },
  { scenario: 'approved then commented', pages: [[approval], [vote('COMMENTED')]], approved: true },
  {
    scenario: 'approval superseded',
    pages: [[approval], [vote('CHANGES_REQUESTED')]],
    approved: false,
  },
  { scenario: 'dismissal', pages: [[vote('DISMISSED')]], approved: false },
  {
    scenario: 'another reviewer still approves',
    pages: [[approval, vote('DISMISSED', 2)]],
    approved: true,
  },
  {
    scenario: 'approval after merge',
    pages: [[vote('APPROVED', 1, '2026-05-03T00:00:00Z')]],
    approved: false,
  },
])('release review gate handles $scenario', ({ pages, approved }) => {
  const step = workflow.jobs.approval.steps.find((step: { id: string }) => step.id === 'reviews')
  const folder = mkdtempSync(join(tmpdir(), 'release-review-'))
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }))
  const output = join(folder, 'output')
  const result = spawnSync(
    'bash',
    ['--norc', '-eo', 'pipefail', '-c', 'gh() { cat; }\n' + step.run],
    {
      env: {
        PATH: process.env.PATH,
        MERGED_AT: '2026-05-02T00:00:00Z',
        GITHUB_OUTPUT: output,
      },
      input: JSON.stringify(pages),
      encoding: 'utf8',
    },
  )
  expect(result.status, result.stderr).toBe(0)
  expect(readFileSync(output, 'utf8').trim()).toBe('approved=' + approved)
})
