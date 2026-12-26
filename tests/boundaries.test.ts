import { ESLint } from 'eslint'
import { expect, test } from 'vitest'

const eslint = new ESLint()

test.each([
  ['apps/web', "import '@flush/poker'"],
  ['apps/web', "export * from '../../../apps/server/src/app.ts'"],
  ['apps/web', "import('@flush/server')"],
  ['apps/web', "export type Defaults = typeof import('@flush/poker').tableDefaults"],
  ['packages/protocol', "import '@flush/poker'"],
  ['packages/poker', "import 'react'"],
  ['packages/poker', "import 'node:net'"],
  ['apps/server', "import '@flush/web'"],
])('%s rejects %s', async (workspace, code) => {
  const [result] = await eslint.lintText(code, { filePath: `${workspace}/src/probe.ts` })
  expect(result?.messages.map((m) => m.ruleId)).toContain('workspace/boundaries')
})
