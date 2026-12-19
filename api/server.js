import 'dotenv/config'
import { readFile } from 'node:fs/promises'
import { createApp } from './app.js'

const port = Number(process.env.PORT ?? 4188)
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer from 1 through 65535.')
}

const baseline = new URL('../handoff/examples/board-1054.json', import.meta.url)
const board = JSON.parse(await readFile(baseline, 'utf8'))
const app = createApp({ readBoard: () => board, source: 'reviewed_fixture' })

app.listen(port, '127.0.0.1', () => {
  console.log(`BellProof sample board: http://127.0.0.1:${port}/api/board`)
})
