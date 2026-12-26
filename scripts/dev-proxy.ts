import { createLogger, type ProxyOptions } from 'vite'

export function devProxy(address: string, logger = createLogger()) {
  // Vite and its proxy both report the same client socket error. Keep upstream
  // failures and failed handshakes visible, even when they have the same code.
  const disconnects = new WeakSet<object>()
  const report = logger.error.bind(logger)
  logger.error = (message, options) => {
    if (options?.error && disconnects.has(options.error)) return
    report(message, options)
  }

  const api: ProxyOptions = {
    target: address,
    ws: true,
    configure(proxy) {
      proxy.on('proxyReqWs', (request, _incoming, client) => {
        request.once('upgrade', () => {
          client.prependOnceListener('error', (error: NodeJS.ErrnoException) => {
            if (error.code !== 'ECONNRESET' && error.code !== 'EPIPE') return
            disconnects.add(error)
            logger.info(`Table WebSocket client disconnected (${error.code})`, { timestamp: true })
          })
        })
      })
    },
  }
  return { customLogger: logger, proxy: { '/health': address, '/api': api } }
}
