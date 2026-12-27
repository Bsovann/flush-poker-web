import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join as joinPath } from 'node:path'
import WebSocket from 'ws'
import { afterEach, expect, test, vi } from 'vitest'
import { entrySchema, responseSchema, snapshotSchema, type Snapshot } from '@flush/protocol'
import { TableStore } from '../apps/server/src/table-store.ts'
import { buildServer } from '../apps/server/src/app.ts'
import { copyTableDatabase } from '../scripts/table-backup.ts'

const origin = 'https://poker.example'
const headers = { origin, host: 'poker.example' }

let base: string
let app: ReturnType<typeof buildServer>
afterEach(async () => {
  vi.restoreAllMocks()
  await app.close()
  vi.useRealTimers()
})

async function start(options?: Parameters<typeof buildServer>[1]) {
  app = buildServer(origin, options)
  base = (await app.listen({ host: '127.0.0.1', port: 0 })).replace('http:', 'ws:')
}

async function open(options?: Parameters<typeof buildServer>[1]) {
  await start(options)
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
  expect((await join(first)).statusCode).toBe(403)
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
test('a failed sweep continues with other rooms and retries both database operations', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
  app = buildServer(origin)
  for (const name of ['Alex', 'Sam']) {
    const created = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers,
      payload: { name },
    })
    expect(created.statusCode).toBe(200)
  }
  const fail = () => {
    throw new Error('Database busy')
  }
  const save = vi.spyOn(TableStore.prototype, 'save').mockImplementationOnce(fail)
  const cleanup = vi.spyOn(TableStore.prototype, 'removeExpired').mockImplementationOnce(fail)
  vi.setSystemTime(Date.now() + 31 * 60 * 1000)
  vi.advanceTimersByTime(30000)
  expect(save).toHaveBeenCalledTimes(2)
  expect(cleanup).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(30000)
  expect(save).toHaveBeenCalledTimes(3)
  expect(save.mock.calls[2]![0].id).toBe(save.mock.calls[0]![0].id)
  expect(cleanup).toHaveBeenCalledTimes(2)
})

test('only the requesting tab receives its acknowledgement, including on rejection', async () => {
  const { host, path, hostCookie } = await open()
  const second = await connect(path, hostCookie)
  second.socket.send(JSON.stringify({ requestId: 1, request: { type: 'sitOut', value: true } }))
  await vi.waitFor(() => {
    expect(second.messages.at(-1)).toEqual({ type: 'ack', requestId: 1 })
    expect(host.read().players[0]?.sittingOut).toBe(true)
  })
  expect(second.read().players[0]?.sittingOut).toBe(true)
  expect(await second.send({ requestId: 2, request: { type: 'deal', hand: 0 } })).toEqual({
    type: 'ack',
    requestId: 2,
    error: 'Wait for two ready players with chips.',
  })
  expect(host.messages.every((frame) => snapshotSchema.safeParse(frame).success)).toBe(true)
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

test('six seats, late joining, hosting and sitting out respect hand boundaries', async () => {
  const { host, path, join } = await open()
  const invite = host.read().invite!
  const joinPlayer = async () => {
    const admission = await join(invite)
    expect(admission.statusCode).toBe(200)
    return connect(path, admission.headers['set-cookie']!.toString().split(';')[0]!)
  }
  const guest = await joinPlayer()
  await vi.waitFor(() => expect(host.read().players[1]?.online).toBe(true))
  await host.send({ type: 'deal', hand: 0 })
  const third = await joinPlayer()
  expect(third.read().players.every((p) => !p.hole)).toBe(true)
  expect(third.read().players[2]?.inHand).toBe(false)
  expect(await host.send({ type: 'transfer', seat: 'C' })).toMatchObject({ type: 'error' })
  const actor = host.read().turn === 'A' ? host : guest
  await actor.send({
    type: 'play',
    hand: 1,
    command: { id: 'fold', version: 1, action: { move: 'fold' } },
  })
  await vi.waitFor(() => expect(host.read().street).toBe('complete'))
  const otherPlayers = []
  for (let i = 0; i < 3; i++) otherPlayers.push(await joinPlayer())
  expect((await join(invite)).statusCode).toBe(403)
  expect(await third.send({ type: 'sitOut', value: true })).toMatchObject({ type: 'table' })
  expect(await host.send({ type: 'transfer', seat: 'B' })).toMatchObject({ host: 'B' })
  await vi.waitFor(() => expect(guest.read().host).toBe('B'))
  expect(await guest.send({ type: 'deal', hand: 1 })).toMatchObject({ hand: 2 })
  await vi.waitFor(() => expect(host.read().hand).toBe(2))
  expect(host.read().players.filter((p) => p.inHand)).toHaveLength(5)
  expect(third.read().players[2]?.inHand).toBe(false)
  expect(await guest.send({ type: 'react', icon: '👏' })).toMatchObject({
    type: 'reaction',
    seat: 'B',
  })
  expect(await guest.send({ type: 'react', icon: '👏' })).toMatchObject({ type: 'error' })
  expect(otherPlayers).toHaveLength(3)
})

test('on timeout, an absent actor folds and the next deadline clears', async () => {
  const { host, path, join } = await open({ turnMs: 1500 })
  const admission = await join(host.read().invite!)
  const guest = await connect(path, admission.headers['set-cookie']!.toString().split(';')[0]!)
  await vi.waitFor(() => expect(host.read().players[1]?.online).toBe(true))
  await host.send({ type: 'deal', hand: 0 })
  const { turn, deadline } = host.read()
  const [actor, observer] = turn === 'A' ? [host, guest] : [guest, host]
  actor.socket.close()
  await vi.waitFor(() => expect(observer.read().street).toBe('complete'), { timeout: 2500 })
  expect(deadline).toBeGreaterThan(0)
  expect(observer.read()).toMatchObject({
    deadline: null,
    lastMove: { seat: turn, action: { move: 'fold' } },
  })
  expect(observer.read().players.reduce((sum, p) => sum + p.stack, 0)).toBe(4000)
})

test('a restarted server restores private cards and an acknowledged call can be retried once', async () => {
  const folder = mkdtempSync(joinPath(tmpdir(), 'flush-poker-'))
  const options = { databasePath: joinPath(folder, 'rooms.sqlite') }
  try {
    const { host, path, join, hostCookie } = await open(options)
    const admission = await join(host.read().invite!)
    const cookie = admission.headers['set-cookie']!.toString().split(';')[0]!
    const guest = await connect(path, cookie)
    await vi.waitFor(() => expect(host.read().players[1]?.online).toBe(true))
    await host.send({ type: 'deal', hand: 0 })
    const button = host.read().button
    const actor = button === 'A' ? host : guest
    const call = {
      type: 'play',
      hand: 1,
      command: { id: 'first', version: 1, action: { move: 'call' } },
    }
    expect(await actor.send(call)).toMatchObject({ pot: 40, revision: 2 })
    const before = actor.read()
    await app.close()
    await start(options)
    const resumed = await connect(path, button === 'A' ? hostCookie : cookie)
    expect(resumed.read().players.find((p) => p.id === button)?.hole).toEqual(
      before.players.find((p) => p.id === button)?.hole,
    )
    expect(resumed.read().deadline).toBe(before.deadline)
    expect(await resumed.send(call)).toMatchObject({ pot: 40, revision: 2 })
    const bigBlindCookie = button === 'A' ? cookie : hostCookie
    const other = await connect(path, bigBlindCookie)
    const raise = {
      type: 'play',
      hand: 1,
      command: { id: 'raise', version: 2, action: { move: 'raiseTo', amount: 40 } },
    }
    expect(await other.send(raise)).toMatchObject({ pot: 60, revision: 3 })
    await vi.waitFor(() => expect(resumed.read().revision).toBe(3))
    const fold = {
      type: 'play',
      hand: 1,
      command: { id: 'fold', version: 3, action: { move: 'fold' } },
    }
    expect(await resumed.send(fold)).toMatchObject({ street: 'complete', revision: 4 })
    const settled = resumed.read()
    const recoveredPath = joinPath(folder, 'recovered.sqlite')
    // Copy with the source connection live so the backup must include its WAL transactions.
    await copyTableDatabase(options.databasePath, recoveredPath)
    await expect(copyTableDatabase(options.databasePath, recoveredPath)).rejects.toMatchObject({
      code: 'EEXIST',
    })
    await app.close()
    await start({ databasePath: recoveredPath })
    const recovered = await connect(path, button === 'A' ? hostCookie : cookie)
    expect(await recovered.send(fold)).toMatchObject({
      street: 'complete',
      revision: 4,
      payouts: settled.payouts,
    })
    expect(recovered.read().players.map((p) => p.stack)).toEqual(
      settled.players.map((p) => p.stack),
    )
  } finally {
    await app.close()
    rmSync(folder, { recursive: true, force: true })
  }
})

test('beta host gate leaves guest invitations available and keeps metrics private', async () => {
  const hostCode = 'a'.repeat(48)
  const metricsToken = 'b'.repeat(48)
  await start({ hostCode, metricsToken })
  const endpoint = '/api/rooms'
  const create = (code?: string) =>
    app.inject({
      method: 'POST',
      url: endpoint,
      headers,
      payload: { name: 'Alex', hostCode: code },
    })
  expect((await app.inject('/api/config')).json()).toEqual({ hostCodeRequired: true })
  expect((await create()).statusCode).toBe(403)
  expect((await create('wrong')).statusCode).toBe(403)
  const room = await create(hostCode)
  expect(room.statusCode).toBe(200)
  const path = endpoint + '/' + entrySchema.parse(room.json()).room
  const hostCookie = room.headers['set-cookie']!.toString().split(';')[0]!
  const host = await connect(path, hostCookie)
  const invite = host.read().invite!
  const guest = await app.inject({
    method: 'POST',
    url: path + '/join',
    headers,
    payload: { name: 'Sam', invite },
  })
  expect(guest.statusCode).toBe(200)
  expect((await app.inject('/ops/metrics')).statusCode).toBe(401)
  const metrics = await app.inject({
    url: '/ops/metrics',
    headers: { authorization: 'Bearer ' + metricsToken },
  })
  expect(metrics.body).toContain('flush_rooms_created_total 1')
  expect(metrics.body).toContain('flush_joins_accepted_total 1')
  for (const secret of [hostCode, metricsToken, invite, hostCookie, 'Alex', 'Sam'])
    expect(metrics.body).not.toContain(secret)
})

test('room creation rate limit ignores forwarded IPs from untrusted peers', async () => {
  await start({ hostCode: 'test' })
  for (let i = 0; i < 13; i++) {
    const reply = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: { ...headers, 'x-forwarded-for': '192.0.2.' + (i + 1) },
      payload: { name: 'Alex', hostCode: 'wrong' },
    })
    expect(reply.statusCode).toBe(i < 12 ? 403 : 429)
    if (i === 12) expect(reply.headers['retry-after']).toBe('60')
  }
})

test('a seat can use three tabs and a disconnected tab frees its slot', async () => {
  const { path, host, hostCookie } = await open()
  const second = await connect(path, hostCookie)
  await connect(path, hostCookie)
  const extra = new WebSocket(base + path + '/live', {
    headers: { ...headers, cookie: hostCookie },
  })
  const code = await new Promise<number>((resolve, reject) => {
    extra.once('close', resolve)
    extra.once('error', reject)
  })
  expect(code).toBe(1013)
  const update = new Promise((resolve) => host.socket.once('message', resolve))
  second.socket.close()
  await update
  expect((await connect(path, hostCookie)).read().you).toBe('A')
})

test('too many socket messages closes the tab without changing its seat cookie', async () => {
  const { host, path, hostCookie } = await open()
  const code = new Promise<number>((resolve) => host.socket.once('close', resolve))
  for (let i = 0; i < 41; i++) host.socket.send('{}')
  expect(await code).toBe(1008)
  expect((await connect(path, hostCookie)).read().you).toBe('A')
})
