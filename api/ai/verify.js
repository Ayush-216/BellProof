import 'dotenv/config'
import { directiveIds, readDirective } from './directives.js'
import { readFile } from 'node:fs/promises'
import { configuredInference } from './inferRules.js'
import { compareRules } from './evaluate.js'

async function main() {
  const args = process.argv.slice(2)
  const live = args[0] === '--live'
  const ids = live ? args.slice(1) : directiveIds
  if ((!live && args.length) || !ids.length || new Set(ids).size !== ids.length ||
      ids.some(id => !directiveIds.includes(id))) {
    throw new Error('Usage: npm run ai:verify [-- --live 1054 1056 1071]')
  }
  if (live && !['bedrock', 'gemini', 'bedrock-fallback'].includes(process.env.AI_MODE)) throw new Error('Select a live AI_MODE first.')
  const expected = JSON.parse(await readFile(new URL('../../handoff/examples/documents.json', import.meta.url)))
  const samples = []
  for (const id of ids) {
    const pages = await readDirective(id)
    samples.push({ id, pages })
    console.log(id, pages[0].text.length, 'characters', id === '1056' ? '(ID and date supplied)' : '')
  }
  if (!live) {
    console.log('Offline input check complete. No model calls.')
    return
  }
  const inferRules = configuredInference({ onAttempt: provider => console.log('Calling', provider), onUsage: usage => console.log('Tokens', usage) })
  for (const { id, pages } of samples) {
    console.log('Checking circular', id)
    const result = await inferRules({ pages })
    const differences = compareRules(result, expected.find(doc => doc.id === id))
    if (differences.length) throw new Error(id + ' requires review: ' + differences.join(', '))
    console.log(id, 'PASS: rule scope, mode, references and evidence pages match.')
  }
}

main().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
