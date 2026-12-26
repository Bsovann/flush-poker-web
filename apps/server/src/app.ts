import Fastify from 'fastify'
import cookie from '@fastify/cookie'
import websocket from '@fastify/websocket'
import { healthSchema } from '@flush/protocol'
import { roomRoutes } from './rooms.ts'

export function buildServer(publicOrigin?: string) {
  const app = Fastify({ bodyLimit: 4096 })
  app.get('/health', async () => healthSchema.parse({ version: 1, status: 'ok' }))
  app.register(cookie)
  app.register(websocket, { options: { maxPayload: 4096 } })
  app.register(roomRoutes, { prefix: '/api', ...(publicOrigin ? { publicOrigin } : {}) })
  return app
}
