import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'
import { tableDefaults } from '@flush/poker'
import { healthSchema } from '@flush/protocol'
import { buildServer } from '../apps/server/src/app.ts'
import { App } from '../apps/web/src/App.tsx'

test('the welcome screen identifies the app and announces the health check', () => {
  const html = renderToStaticMarkup(<App />)
  expect(html).toContain('<main>')
  expect(html).toMatch(/<h1>.*Flush .*Poker.*<\/h1>/)
  expect(html).toContain('role="status"')
})

test('GET /health returns only the public versioned message', async () => {
  const server = buildServer()
  try {
    const response = await server.inject({ method: 'GET', url: '/health' })
    expect(response.statusCode).toBe(200)
    expect(healthSchema.parse(response.json())).toEqual({ version: 1, status: 'ok' })
  } finally {
    await server.close()
  }
})

test.each([
  null,
  { status: 'ok' },
  { version: 2, status: 'ok' },
  { version: 1, status: 'unknown' },
  { version: 1, status: 'ok', deck: ['Ac'] },
])('reject malformed or overexposed health data %j', (value) => {
  expect(healthSchema.safeParse(value).success).toBe(false)
})

test('the rules package exposes the proposed defaults', () => {
  expect(tableDefaults).toEqual({
    minSeats: 2,
    maxSeats: 6,
    startingChips: 2000,
    smallBlind: 10,
    bigBlind: 20,
  })
})
