import { buildServer } from './app.ts'

const app = buildServer()
const address = await app.listen({ host: '127.0.0.1', port: 3000 })
console.log(`Health: ${address}/health`)
