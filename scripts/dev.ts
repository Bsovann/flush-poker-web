import { createServer } from 'vite'
import { buildServer } from '../apps/server/src/app.ts'

const api = buildServer(undefined, {
  databasePath: process.env.TABLE_DB_PATH ?? '.data/dev.sqlite',
})
const address = await api.listen({ host: '127.0.0.1', port: 3000 })
console.log(`Health: ${address}/health`)

const web = await createServer({
  root: 'apps/web',
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: { '/health': address, '/api': { target: address, ws: true } },
  },
})
await web.listen()
web.printUrls()
