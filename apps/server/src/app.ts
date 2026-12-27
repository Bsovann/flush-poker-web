import Fastify, { LogController } from 'fastify'
import cookie from '@fastify/cookie'
import websocket from '@fastify/websocket'
import { betaConfigSchema, healthSchema } from '@flush/protocol'
import { roomRoutes } from './rooms.ts'
import { betaMetrics, secretMatches } from './beta.ts'

export function buildServer(
  publicOrigin?: string,
  {
    databasePath = ':memory:',
    turnMs = 30000,
    hostCode,
    metricsToken,
    trustedProxy,
    logging = false,
  }: {
    databasePath?: string
    turnMs?: number
    hostCode?: string
    metricsToken?: string
    trustedProxy?: string
    logging?: boolean
  } = {},
) {
  if (!Number.isSafeInteger(turnMs) || turnMs < 1) throw new Error('Invalid turn duration')
  const app = Fastify({
    bodyLimit: 4096,
    trustProxy: trustedProxy ?? false,
    logger: logging,
    logController: new LogController({ disableRequestLogging: true }),
  })
  const metrics = betaMetrics()
  if (metricsToken) {
    app.addHook('onReady', async () => {
      metrics.start()
    })
    app.addHook('onClose', async () => {
      metrics.stop()
    })
    app.get('/ops/metrics', async (request, reply) => {
      reply.header('Cache-Control', 'no-store')
      if (!secretMatches('Bearer ' + metricsToken, request.headers.authorization))
        return reply.code(401).send()
      return reply.type('text/plain; version=0.0.4; charset=utf-8').send(metrics.report())
    })
  }
  app.addHook('onSend', async (_req, reply) => {
    reply.header('Referrer-Policy', 'same-origin')
    reply.header('X-Content-Type-Options', 'nosniff')
    reply.header('X-Frame-Options', 'DENY')
  })
  app.get('/api/config', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store')
    return betaConfigSchema.parse({ hostCodeRequired: !!hostCode })
  })
  app.get('/health', async () => healthSchema.parse({ version: 1, status: 'ok' }))
  app.register(cookie)
  app.register(websocket, { options: { maxPayload: 4096 } })
  app.register(roomRoutes, {
    prefix: '/api',
    databasePath,
    turnMs,
    metrics: metrics.stats,
    ...(hostCode ? { hostCode } : {}),
    ...(publicOrigin ? { publicOrigin } : {}),
  })
  return app
}
