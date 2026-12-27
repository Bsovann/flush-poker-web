import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import WebSocket from 'ws'
import { entrySchema, snapshotSchema, type Snapshot, type TableRequest } from '@flush/protocol'
import { buildServer } from '../apps/server/src/app.ts'

const count = Number(process.argv[2] ?? 20)
if (!Number.isInteger(count) || count < 1 || count > 40)
  throw new Error('Choose 1–40 six-seat test tables')
const directory = await mkdtemp(join(tmpdir(), 'flush-beta-load-'))
const origin = 'https://beta.example'
const hostCode = randomBytes(24).toString('hex')
const metricsToken = randomBytes(24).toString('hex')
// This disposable server listens only on loopback. Test clients simulate distinct proxy IPs.
const app = buildServer(origin, {
  databasePath: join(directory, 'tables.sqlite'),
  hostCode,
  metricsToken,
  trustedProxy: '127.0.0.1',
})
const sockets = new Set<WebSocket>()
const latencies: number[] = []

try {
  const address = await app.listen({ host: '127.0.0.1', port: 0 })
  async function runTable(index: number) {
    const headers = { origin, 'x-forwarded-for': '192.0.2.' + (index + 1) }
    async function enter(path: string, payload: object) {
      const response = await fetch(address + path, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      assert.equal(response.status, 200)
      return {
        room: entrySchema.parse(await response.json()).room,
        cookie: response.headers.get('set-cookie')!.split(';')[0]!,
      }
    }
    async function connect(path: string, cookie: string) {
      const socket = new WebSocket(address.replace('http:', 'ws:') + path + '/live', {
        headers: { ...headers, cookie },
      })
      sockets.add(socket)
      let latest: Snapshot | undefined
      let failure: Error | undefined
      socket.on('error', (err) => {
        failure = err
      })
      socket.on('message', (raw) => {
        const message: unknown = JSON.parse(raw.toString())
        const result = snapshotSchema.safeParse(message)
        if (result.success) latest = result.data
      })
      async function waitFor(predicate: (view: Snapshot) => boolean): Promise<Snapshot> {
        const until = performance.now() + 8000
        for (;;) {
          if (failure) throw failure
          if (latest && predicate(latest)) return latest
          if (socket.readyState === WebSocket.CLOSED || performance.now() >= until)
            throw new Error('Timed out waiting for table update')
          await new Promise((resolve) => setTimeout(resolve, 5))
        }
      }
      await waitFor(() => true)
      return { send: (command: TableRequest) => socket.send(JSON.stringify(command)), waitFor }
    }

    const first = await enter('/api/rooms', { name: 'Host', hostCode })
    const path = '/api/rooms/' + first.room
    const host = await connect(path, first.cookie)
    const { invite } = await host.waitFor((view) => !!view.invite)
    const guests = await Promise.all(
      Array.from({ length: 5 }, async (_, i) => {
        const guest = await enter(path + '/join', { name: 'Guest ' + (i + 1), invite })
        return connect(path, guest.cookie)
      }),
    )
    const players = new Map(
      await Promise.all(
        [host, ...guests].map(
          async (player) => [(await player.waitFor(() => true)).you, player] as const,
        ),
      ),
    )
    await host.waitFor((view) => view.players.length === 6 && view.players.every((p) => p.online))
    for (let hand = 1; hand <= 2; hand++) {
      host.send({ type: 'deal', hand: hand - 1 })
      let view = await host.waitFor((view) => view.hand === hand)
      while (view.street !== 'complete') {
        const actor = players.get(view.turn!)!
        const own = await actor.waitFor(
          (current) => current.hand === hand && current.revision === view.revision,
        )
        assert.equal(own.players.find((p) => p.id === own.you)?.hole?.length, 2)
        assert(own.players.filter((p) => p.id !== own.you).every((p) => !p.hole))
        const revision = view.revision
        const started = performance.now()
        actor.send({
          type: 'play',
          hand,
          command: {
            id: String(revision),
            version: revision,
            action: { move: own.legal?.call ? 'call' : 'check' },
          },
        })
        view = await host.waitFor((current) => current.revision > revision)
        latencies.push(performance.now() - started)
      }
      assert.equal(view.board.length, 5)
      assert.equal(
        view.players.reduce((sum, p) => sum + p.stack, 0),
        12000,
      )
    }
  }
  await Promise.all(Array.from({ length: count }, (_, i) => runTable(i)))
  const response = await fetch(address + '/ops/metrics', {
    headers: { authorization: 'Bearer ' + metricsToken },
  })
  assert.equal(response.status, 200)
  const metrics = await response.text()
  const measure = (name: string) =>
    Number(metrics.match(new RegExp('^flush_' + name + ' (.+)$', 'm'))?.[1])
  assert.equal(measure('live_connections'), count * 6)
  assert.equal(measure('table_errors_total'), 0)
  assert.equal(measure('rate_limited_total'), 0)
  const sorted = latencies.toSorted((a, b) => a - b)
  const p95 = sorted[Math.ceil(sorted.length * 0.95) - 1]!
  console.log(
    `${count} tables · ${count * 6} connections · ${sorted.length} moves · p95 move-to-view ${p95.toFixed(1)} ms`,
  )
  assert(p95 < 1000, 'Expected p95 move-to-view latency below 1 second')
} finally {
  for (const socket of sockets) socket.terminate()
  await app.close()
  await rm(directory, { recursive: true, force: true })
}
