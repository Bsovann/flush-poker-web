import staticFiles from '@fastify/static'
import { resolve } from 'node:path'
import { buildServer } from './app.ts'

const origin = process.env.PUBLIC_ORIGIN ? new URL(process.env.PUBLIC_ORIGIN) : undefined
if (origin && origin.protocol !== 'https:') throw new Error('PUBLIC_ORIGIN requires HTTPS')
const app = buildServer(origin?.origin, {
  databasePath: process.env.TABLE_DB_PATH ?? '.data/tables.sqlite',
})
app.register(staticFiles, { root: resolve('apps/web/dist') })
const address = await app.listen({
  host: process.env.HOST ?? '127.0.0.1',
  port: Number(process.env.PORT ?? 3000),
})
console.log(`Flush Poker: ${address}`)
