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
  options: { publicOrigin?: string; databasePath: string; turnMs: number },
) {
  const store = new TableStore(options.databasePath)
  const tables = new Map(
    store.load().map((state) => [state.id, new Table(store, options.turnMs, state)]),
  )
  const turns = setInterval(
    () => {
      for (const table of tables.values()) {
        try {
          table.expireTurn()
        } catch (err) {
          app.log.error({ err }, 'Could not persist the timeout move')
        }
      }
    },
    Math.min(250, options.turnMs),
  )
  turns.unref()
  const awaitingPong = new WeakSet<WebSocket>()
  const sweep = setInterval(() => {
    for (const table of tables.values()) {
      if (table.expired) tables.delete(table.id)
      else {
        try {
          table.expireInvite()
        } catch (err) {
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
    try {
      store.removeExpired()
    } catch (err) {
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
    const data = createSchema.safeParse(request.body)
    if (!data.success) return reply.code(400).send(error('Enter a name up to 20 characters.'))
    if (tables.size >= 1000) return reply.code(503).send(error('Tables are busy. Try again later.'))
    const table = new Table(store, options.turnMs)
    const secret = table.admit(data.data.name)!
    tables.set(table.id, table)
    return grant(reply, table, secret, secure)
  })
  app.post<RoomRoute>('/rooms/:room/join', async (request, reply) => {
    const data = joinSchema.safeParse(request.body)
    const table = tables.get(request.params.room)
    if (!data.success) return reply.code(400).send(error('Check your name and invite link.'))
    if (table?.member(request.cookies[cookieName])) return entrySchema.parse({ room: table.id })
    const secret = table?.admit(data.data.name, data.data.invite)
    if (!table || !secret)
      return reply
        .code(403)
        .send(error('This invite has expired, been replaced or the table is full.'))
    table.publish()
    return grant(reply, table, secret, secure)
  })

  app.get<RoomRoute>(
    '/rooms/:room/live',
    { websocket: true },
    (socket, request: FastifyRequest<RoomRoute>) => {
      const table = tables.get(request.params.room)
      const member = table?.member(request.cookies[cookieName])
      if (!table || !member) {
        socket.close(4401, 'Seat unavailable')
        return
      }
      table.connect(socket, member)
      socket.on('pong', () => awaitingPong.delete(socket))
      socket.on('message', (raw, binary) => {
        if (table.expired) return socket.close(4401, 'Table expired')
        let input: unknown
        try {
          input = binary ? null : JSON.parse(raw.toString())
        } catch {
          input = null
        }
        const parsed = requestFrameSchema.safeParse(input)
        if (!parsed.success) return socket.send(JSON.stringify(error('Invalid table message.')))
        const frame = parsed.data
        const command = 'request' in frame ? frame.request : frame
        let problem: string | undefined
        try {
          table.expireTurn()
          problem = table.handle(member, command)
          if (!problem && command.type !== 'react') table.publish()
        } catch (err) {
          app.log.error({ err }, 'Could not process the table update')
          problem = 'The table could not save the update. Try again.'
        }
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
