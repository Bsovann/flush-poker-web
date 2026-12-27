import type { WebSocket } from '@fastify/websocket'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import {
  ackSchema,
  createSchema,
  entrySchema,
  errorSchema,
  joinSchema,
  requestFrameSchema,
} from '@flush/protocol'
import { Table } from './table.ts'
import { TableStore } from './table-store.ts'
import { RateLimit, secretMatches, type betaMetrics } from './beta.ts'

const cookieName = 'flushSeat'
const error = (message: string) => errorSchema.parse({ type: 'error', message })
type RoomRoute = { Params: { room: string } }

function grant(reply: FastifyReply, table: Table, secret: string, secure: boolean) {
  reply.setCookie(cookieName, secret, {
    httpOnly: true,
    sameSite: 'strict',
    secure,
    path: '/api/rooms/' + table.id,
    maxAge: Math.ceil((table.expires - Date.now()) / 1000),
  })
  return entrySchema.parse({ room: table.id })
}

export async function roomRoutes(
  app: FastifyInstance,
  options: {
    publicOrigin?: string
    databasePath: string
    turnMs: number
    hostCode?: string
    metrics: ReturnType<typeof betaMetrics>['stats']
  },
) {
  const store = new TableStore(options.databasePath)
  const tables = new Map(
    store.load().map((state) => [state.id, new Table(store, options.turnMs, state)]),
  )
  const { metrics } = options
  metrics.active_rooms = tables.size
  const admission = new RateLimit(60000)
  const connectionsByIp = new Map<string, number>()
  const rateError = 'Too many requests. Wait a minute and try again.'
  function allow(request: FastifyRequest, reply: FastifyReply, route: string, limit: number) {
    if (admission.allow(route + ':' + request.ip, limit)) return true
    metrics.rate_limited_total++
    void reply.header('Retry-After', '60').code(429).send(error(rateError))
    return false
  }
  const turns = setInterval(
    () => {
      for (const table of tables.values()) {
        try {
          table.expireTurn()
        } catch (err) {
          metrics.table_errors_total++
          app.log.error({ err }, 'Could not persist the timeout move')
        }
      }
    },
    Math.min(250, options.turnMs),
  )
  turns.unref()
  const awaitingPong = new WeakSet<WebSocket>()
  const sweep = setInterval(() => {
    admission.sweep()
    for (const table of tables.values()) {
      if (table.expired) tables.delete(table.id)
      else {
        try {
          table.expireInvite()
        } catch (err) {
          metrics.table_errors_total++
          app.log.error({ err }, 'Could not persist invite expiration')
        }
      }
      for (const socket of table.connections()) {
        if (table.expired) socket.close(4401, 'Table expired')
        else if (awaitingPong.has(socket)) socket.terminate()
        else {
          awaitingPong.add(socket)
          socket.ping()
        }
      }
    }
    metrics.active_rooms = tables.size
    try {
      store.removeExpired()
    } catch (err) {
      metrics.table_errors_total++
      app.log.error({ err }, 'Could not delete expired rooms')
    }
  }, 30000)
  sweep.unref()
  app.addHook('onClose', async () => {
    clearInterval(sweep)
    clearInterval(turns)
    tables.clear()
    store.close()
  })

  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store')
    const { origin, host } = request.headers
    const local = host && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)
    const expected = options.publicOrigin ?? (local ? 'http://' + host : undefined)
    if (!expected || origin !== expected)
      return reply.code(403).send(error('Use the original table address.'))
  })
  const secure = options.publicOrigin?.startsWith('https://') ?? false
  app.post('/rooms', async (request, reply) => {
    if (!allow(request, reply, 'create', 12)) return reply
    const data = createSchema.safeParse(request.body)
    if (!data.success) return reply.code(400).send(error('Enter a name up to 20 characters.'))
    if (options.hostCode && !secretMatches(options.hostCode, data.data.hostCode)) {
      return reply.code(403).send(error('Enter a valid beta host code to create a table.'))
    }
    if (tables.size >= 1000) return reply.code(503).send(error('Tables are busy. Try again later.'))
    const table = new Table(store, options.turnMs)
    const secret = table.admit(data.data.name)!
    tables.set(table.id, table)
    metrics.active_rooms = tables.size
    metrics.rooms_created_total++
    return grant(reply, table, secret, secure)
  })
  app.post<RoomRoute>('/rooms/:room/join', async (request, reply) => {
    if (!allow(request, reply, 'join', 36)) return reply
    const data = joinSchema.safeParse(request.body)
    const table = tables.get(request.params.room)
    if (!data.success) {
      metrics.joins_rejected_total++
      return reply.code(400).send(error('Check your name and invite link.'))
    }
    if (table?.member(request.cookies[cookieName])) return entrySchema.parse({ room: table.id })
    const secret = table?.admit(data.data.name, data.data.invite)
    if (!table || !secret) {
      metrics.joins_rejected_total++
      return reply
        .code(403)
        .send(error('This invite has expired, been replaced or the table is full.'))
    }
    metrics.joins_accepted_total++
    table.publish()
    return grant(reply, table, secret, secure)
  })

  app.get<RoomRoute>(
    '/rooms/:room/live',
    {
      websocket: true,
      preValidation: async (request, reply) => {
        if (!allow(request, reply, 'upgrade', 60)) return reply
      },
    },
    (socket, request: FastifyRequest<RoomRoute>) => {
      const table = tables.get(request.params.room)
      const member = table?.member(request.cookies[cookieName])
      if (!table || !member) {
        socket.close(4401, 'Seat unavailable')
        return
      }
      const ip = request.ip
      const open = connectionsByIp.get(ip) ?? 0
      if (open >= 48 || metrics.live_connections >= 400 || table.connectionsFor(member) >= 3) {
        metrics.rate_limited_total++
        socket.close(1013, 'Too many active connections')
        return
      }
      metrics.live_connections++
      metrics.live_connections_opened_total++
      connectionsByIp.set(ip, open + 1)
      socket.once('close', () => {
        metrics.live_connections--
        const remaining = (connectionsByIp.get(ip) ?? 1) - 1
        if (remaining) connectionsByIp.set(ip, remaining)
        else connectionsByIp.delete(ip)
      })
      const messages = new RateLimit(10000, 1)
      table.connect(socket, member)
      socket.on('pong', () => awaitingPong.delete(socket))
      socket.on('message', (raw, binary) => {
        if (!messages.allow('socket', 40)) {
          metrics.rate_limited_total++
          return socket.close(1008, 'Too many messages')
        }
        if (table.expired) return socket.close(4401, 'Table expired')
        let input: unknown
        try {
          input = binary ? null : JSON.parse(raw.toString())
        } catch {
          input = null
        }
        const parsed = requestFrameSchema.safeParse(input)
        if (!parsed.success) {
          metrics.commands_rejected_total++
          return socket.send(JSON.stringify(error('Invalid table message.')))
        }
        const frame = parsed.data
        const command = 'request' in frame ? frame.request : frame
        let problem: string | undefined
        const started = performance.now()
        try {
          table.expireTurn()
          problem = table.handle(member, command)
          if (!problem && command.type !== 'react') table.publish()
        } catch (err) {
          metrics.table_errors_total++
          app.log.error({ err }, 'Could not process the table update')
          problem = 'The table could not save the update. Try again.'
        }
        metrics.command_seconds_count++
        metrics.command_seconds_sum += (performance.now() - started) / 1000
        if (problem) metrics.commands_rejected_total++
        if ('requestId' in frame) {
          const ack = ackSchema.parse({ type: 'ack', requestId: frame.requestId, error: problem })
          socket.send(JSON.stringify(ack))
        } else if (problem) socket.send(JSON.stringify(error(problem)))
      })
      table.expireTurn()
      table.publish()
    },
  )
}
