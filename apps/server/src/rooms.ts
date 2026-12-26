import type { WebSocket } from '@fastify/websocket'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { createSchema, entrySchema, errorSchema, joinSchema, requestSchema } from '@flush/protocol'
import { Table, roomLifetime } from './table.ts'

const cookieName = 'flushSeat'
const error = (message: string) => errorSchema.parse({ type: 'error', message })
type RoomRoute = { Params: { room: string } }

function grant(reply: FastifyReply, table: Table, secret: string, secure: boolean) {
  reply.setCookie(cookieName, secret, {
    httpOnly: true,
    sameSite: 'strict',
    secure,
    path: '/api/rooms/' + table.id,
    maxAge: Math.ceil(roomLifetime / 1000),
  })
  return entrySchema.parse({ room: table.id })
}

export async function roomRoutes(app: FastifyInstance, options: { publicOrigin?: string }) {
  const tables = new Map<string, Table>()
  const awaitingPong = new WeakSet<WebSocket>()
  const sweep = setInterval(() => {
    for (const table of tables.values()) {
      if (table.expired) tables.delete(table.id)
      else table.expireInvite()
      for (const member of table.members) {
        for (const socket of member.sockets) {
          if (table.expired) socket.close(4401, 'Table expired')
          else if (awaitingPong.has(socket)) socket.terminate()
          else {
            awaitingPong.add(socket)
            socket.ping()
          }
        }
      }
    }
  }, 30000)
  sweep.unref()
  app.addHook('onClose', async () => {
    clearInterval(sweep)
    tables.clear()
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
    const table = new Table()
    tables.set(table.id, table)
    return grant(reply, table, table.admit(data.data.name)!, secure)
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
        .send(
          error('This link has expired or both seats are taken. Ask the host for a new invite.'),
        )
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
      member.sockets.add(socket)
      socket.on('pong', () => awaitingPong.delete(socket))
      socket.on('close', () => {
        member.sockets.delete(socket)
        table.publish()
      })
      socket.on('message', (raw, binary) => {
        if (table.expired) return socket.close(4401, 'Table expired')
        let input: unknown
        try {
          input = binary ? null : JSON.parse(raw.toString())
        } catch {
          input = null
        }
        const parsed = requestSchema.safeParse(input)
        const problem = parsed.success
          ? table.handle(member, parsed.data)
          : 'Invalid table message.'
        if (problem) socket.send(JSON.stringify(error(problem)))
        else table.publish()
      })
      table.publish()
    },
  )
}
