import Fastify from 'fastify'
import { healthSchema } from '@flush/protocol'

export function buildServer() {
  const app = Fastify()
  app.get('/health', async () => healthSchema.parse({ version: 1, status: 'ok' }))
  return app
}
