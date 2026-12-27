import staticFiles from '@fastify/static'
import { isAbsolute, resolve } from 'node:path'
import { buildServer } from './app.ts'

const origin = process.env.PUBLIC_ORIGIN ? new URL(process.env.PUBLIC_ORIGIN) : undefined
if (origin && origin.protocol !== 'https:') throw new Error('PUBLIC_ORIGIN requires HTTPS')
const hostCode = process.env.BETA_HOST_CODE
const metricsToken = process.env.BETA_METRICS_TOKEN
const validSecret = (s: string | undefined) => !!s && /^[a-f0-9]{48}$/.test(s)
if (origin && (!validSecret(hostCode) || !validSecret(metricsToken) || hostCode === metricsToken)) {
  throw new Error(
    'A public origin requires two distinct 48-character hex secrets in BETA_HOST_CODE and BETA_METRICS_TOKEN',
  )
}
const databasePath = process.env.TABLE_DB_PATH
if (origin && (!databasePath || !isAbsolute(databasePath))) {
  throw new Error('A public origin requires an absolute TABLE_DB_PATH on a persistent volume')
}
const app = buildServer(origin?.origin, {
  ...(hostCode ? { hostCode } : {}),
  ...(metricsToken ? { metricsToken } : {}),
  ...(process.env.TRUSTED_PROXY ? { trustedProxy: process.env.TRUSTED_PROXY } : {}),
  logging: true,
  databasePath: databasePath ?? '.data/tables.sqlite',
})
app.register(staticFiles, { root: resolve('apps/web/dist') })
const address = await app.listen({
  host: process.env.HOST ?? '127.0.0.1',
  port: Number(process.env.PORT ?? 3000),
})
console.log(`Flush Poker: ${address}`)
async function shutdown() {
  await app.close()
}
process.once('SIGTERM', shutdown)
process.once('SIGINT', shutdown)
