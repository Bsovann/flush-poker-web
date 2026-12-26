import { once } from 'node:events'
import type { Socket } from 'node:net'
import { createLogger, createServer } from 'vite'
import { WebSocket, WebSocketServer } from 'ws'
import { expect, test, vi } from 'vitest'
import { devProxy } from '../scripts/dev-proxy.ts'

test('only a client reset after upgrade becomes a single disconnect notice', async () => {
  const host = '127.0.0.1'
  const upstream = new WebSocketServer({ host, port: 0 })
  await once(upstream, 'listening')
  const address = upstream.address()
  if (typeof address !== 'object' || !address) throw new Error('Missing test server address')
  const error = vi.fn()
  const info = vi.fn()
  const { customLogger, proxy } = devProxy(`http://${host}:${address.port}`, {
    ...createLogger(),
    error,
    info,
  })
  const web = await createServer({
    configFile: false,
    customLogger,
    optimizeDeps: { noDiscovery: true },
    server: { host, port: 0, hmr: false, watch: null, proxy },
  })
  try {
    await web.listen()
    const url = new URL('/api/rooms/test/live', web.resolvedUrls!.local[0])
    url.protocol = 'ws:'
    for (const side of ['client', 'upstream']) {
      const connected = once(upstream, 'connection')
      const client = new WebSocket(url)
      const upgraded = once(client, 'upgrade')
      const opened = once(client, 'open')
      const [, request] = await connected
      const [response] = await upgraded
      await opened
      info.mockClear()
      const socket: Socket = side === 'client' ? response.socket : request.socket
      socket.resetAndDestroy()
      if (side === 'client') {
        await vi.waitFor(() => expect(info).toHaveBeenCalledTimes(1))
        expect(info.mock.calls[0]![0]).toContain('ECONNRESET')
        expect(error).not.toHaveBeenCalled()
      } else {
        await vi.waitFor(() => expect(error).toHaveBeenCalled())
        expect(error.mock.calls[0]![1].error.code).toBe('ECONNRESET')
      }
    }
  } finally {
    for (const client of upstream.clients) client.terminate()
    upstream.close()
    await web.close()
  }
})
