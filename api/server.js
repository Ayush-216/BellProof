import 'dotenv/config'
import { createApp } from './app.js'
import { openStore } from './database/store.js'

const port = Number(process.env.PORT ?? 4188)
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer from 1 through 65535.')
}

const store = openStore(process.env.DATABASE_PATH)
const app = createApp({ readBoard: store.readBoard, source: 'sqlite' })

const server = app.listen(port, '127.0.0.1', () => {
  console.log(`BellProof historical board: http://127.0.0.1:${port}/api/board`)
})

server.once('close', store.close)
process.once('SIGINT', () => server.close())
process.once('SIGTERM', () => server.close())
