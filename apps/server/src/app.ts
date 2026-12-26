import Fastify from 'fastify'
import cookie from '@fastify/cookie'
import websocket from '@fastify/websocket'
import { healthSchema } from '@flush/protocol'
import { roomRoutes } from './rooms.ts'

export function buildServer(
  publicOrigin?: string,
  { databasePath = ':memory:', turnMs = 30000 } = {},
) {
  if (!Number.isSafeInteger(turnMs) || turnMs < 1) throw new Error('Invalid turn duration')
  const app = Fastify({ bodyLimit: 4096 })
  app.get('/health', async () => healthSchema.parse({ version: 1, status: 'ok' }))
  app.register(cookie)
  app.register(websocket, { options: { maxPayload: 4096 } })
  app.register(roomRoutes, {
    prefix: '/api',
    databasePath,
    turnMs,
    ...(publicOrigin ? { publicOrigin } : {}),
  })
  return app
}
