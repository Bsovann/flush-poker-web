import WebSocket from 'ws'
import { afterEach, expect, test, vi } from 'vitest'
import { entrySchema, responseSchema, snapshotSchema, type Snapshot } from '@flush/protocol'
import { buildServer } from '../apps/server/src/app.ts'

const origin = 'https://poker.example'
const headers = { origin, host: 'poker.example' }
const server = () => buildServer(origin)
let base: string
let app: ReturnType<typeof server>
afterEach(async () => {
  vi.restoreAllMocks()
  await app.close()
})

async function open() {
  app = server()
  base = (await app.listen({ host: '127.0.0.1', port: 0 })).replace('http:', 'ws:')
  const created = await app.inject({
    method: 'POST',
    url: '/api/rooms',
    headers,
    payload: { name: 'Alex' },
  })
  expect(created.statusCode).toBe(200)
  expect(created.headers['set-cookie']).toEqual(
    expect.stringMatching(/HttpOnly; Secure; SameSite=Strict/),
  )
  const path = '/api/rooms/' + entrySchema.parse(created.json()).room
  const hostCookie = created.headers['set-cookie']!.toString().split(';')[0]!
  const host = await connect(path, hostCookie)
  const join = (invite: string) =>
    app.inject({ method: 'POST', url: path + '/join', headers, payload: { name: 'Sam', invite } })
  return { path, hostCookie, host, join }
}

async function connect(path: string, cookie: string) {
  const messages: unknown[] = []
  const socket = new WebSocket(base + path + '/live', { headers: { ...headers, cookie } })
  socket.on('message', (raw) => messages.push(JSON.parse(raw.toString())))
  function read() {
    return snapshotSchema.parse(messages.findLast((m) => snapshotSchema.safeParse(m).success))
  }
  async function send(data: unknown) {
    const before = messages.length
    socket.send(JSON.stringify(data))
    await vi.waitFor(() => expect(messages.length).toBeGreaterThan(before), { interval: 5 })
    return responseSchema.parse(messages.at(-1))
  }
  await vi.waitFor(() => expect(messages.length).toBeGreaterThan(0), { interval: 5 })
  return { socket, read, send, messages }
}
test('only same-origin guests with a valid invite can join and recover their own seat', async () => {
  const { host, path, join, hostCookie } = await open()
  const first = host.read().invite!
  await host.send({ type: 'rotate' })
  expect((await join(first)).statusCode).toBe(403)
  const invite = host.read().invite!
  const admitted = await join(invite)
  expect((await join(invite)).statusCode).toBe(403)
  const cookie = admitted.headers['set-cookie']!.toString().split(';')[0]!
  const guest = await connect(path, cookie)
  expect(guest.read().you).toBe('B')
  expect(guest.read().invite).toBeUndefined()
  expect(JSON.stringify(guest.messages)).not.toContain(hostCookie.split('=')[1]!)
  await expect(
    app.injectWS(path + '/live', {
      headers: { ...headers, origin: 'https://other.example', cookie },
    }),
  ).rejects.toThrow('403')
  const stranger = new WebSocket(base + path + '/live', { headers })
  await vi.waitFor(() => expect(stranger.readyState).toBe(stranger.CLOSED))
  expect(await guest.send({ type: 'deal', hand: 0 })).toMatchObject({ type: 'error' })
  await vi.waitFor(() => expect(host.read().players[1]!.online).toBe(true))
  await host.send({ type: 'deal', hand: 0 })
  await vi.waitFor(() => expect(guest.read().street).toBe('preflop'))
  const cards = guest.read().players[1]!.hole
  guest.socket.close()
  await vi.waitFor(() => expect(host.read().players[1]!.online).toBe(false))
  const reconnected = await connect(path, cookie)
  expect(reconnected.read().players[1]!.hole).toEqual(cards)
  expect(reconnected.read().players[0]!.hole).toBeUndefined()
})
test('inactive invites and expired sessions are rejected', async () => {
  const { host, join, path, hostCookie } = await open()
  const now = Date.now()
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 31 * 60 * 1000)
  expect((await join(host.read().invite!)).statusCode).toBe(403)
  clock.mockReturnValue(now + 7 * 60 * 60 * 1000)
  const stranger = new WebSocket(base + path + '/live', {
    headers: { ...headers, cookie: hostCookie },
  })
  await vi.waitFor(() => expect(stranger.readyState).toBe(stranger.CLOSED))
})
test('two sockets play to showdown, reject duplicate debits and rotate the dealer', async () => {
  const { host, join, path } = await open()
  const admitted = await join(host.read().invite!)
  const guest = await connect(path, admitted.headers['set-cookie']!.toString().split(';')[0]!)
  await vi.waitFor(() => expect(host.read().players[1]!.online).toBe(true))
  await host.send({ type: 'deal', hand: 0 })
  await vi.waitFor(() => expect(guest.read().street).toBe('preflop'))
  const button = host.read().button
  const actor = (view: Snapshot) => (view.turn === 'A' ? host : guest)
  const waiting = button === 'A' ? guest : host
  const play = {
    type: 'play',
    hand: 1,
    command: { id: 'first', version: 1, action: { move: 'call' } },
  }
  expect(await waiting.send(play)).toMatchObject({ type: 'error' })
  const first = actor(host.read())
  expect(await first.send({ ...play, seat: button })).toMatchObject({ type: 'error' })
  for (const client of [host, guest]) {
    const view = client.read()
    expect(view.players.find((p) => p.id !== view.you)?.hole).toBeUndefined()
    expect(view.players.find((p) => p.id === view.you)?.hole).toHaveLength(2)
    expect(snapshotSchema.safeParse({ ...view, deck: [] }).success).toBe(false)
  }
  for (let i = 0; i < 2; i++) expect(await first.send(play)).toMatchObject({ pot: 40, revision: 2 })
  for (let version = 2; version <= 8; version++) {
    await vi.waitFor(() => expect(host.read().revision).toBe(version), { interval: 5 })
    const current = actor(host.read())
    await current.send({
      type: 'play',
      hand: 1,
      command: { id: String(version), version, action: { move: 'check' } },
    })
  }
  await vi.waitFor(() => expect(host.read().street).toBe('complete'))
  const result = host.read()
  expect(result.players.every((p) => p.hole?.length === 2)).toBe(true)
  expect(result.players.reduce((sum, p) => sum + p.award, 0)).toBe(40)
  expect(result.players.reduce((sum, p) => sum + p.stack, 0)).toBe(4000)
  await host.send({ type: 'deal', hand: 1 })
  expect(host.read().button).not.toBe(button)
  expect(await host.send(play)).toMatchObject({ type: 'error' })
})
