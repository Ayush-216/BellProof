import 'dotenv/config'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { configuredInference } from './inferRules.js'
import { compareRules } from './evaluate.js'
import { preparePages } from './validation.js'

// Test only the public originals. Never send arbitrary files from a teammate's computer.
const hashes = {
  '1054': 'dd7d73b3fae5b458f83d54ec80e305abfe29f26328a4b76d096c41a9c181e2d6',
  '1056': '39ad67574de71dc6d58eb243463ed80ab4cb8eebf1a25d073a0230acc0294d95',
  '1071': '7ddfe60495ee784fd0ce44b7fb917e2f4225cec0ffc237602af7d24ec86784fb'
}

async function readDirective(id) {
  const url = new URL('../../data/' + id + '.pdf', import.meta.url)
  const bytes = await readFile(url)
  if (createHash('sha256').update(bytes).digest('hex') !== hashes[id]) {
    throw new Error('PDF differs from the reviewed original. Use the team kit.')
  }
  const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0 })
  try {
    const pdf = await task.promise
    const page = await pdf.getPage(1)
    const content = await page.getTextContent()
    const text = content.items.map(item => item.str).join(' ').trim()
    if (text.length < 200) throw new Error('Insufficient directive text.')
    // The scanned header of this specific original has a broken text layer.
    const header = id === '1056' ? 'Verified source header: No. 1056 dated 15.12.2025. ' : ''
    return preparePages([{ page: 1, text: header + text }])
  } finally {
    await task.destroy()
  }
}

async function main() {
  const args = process.argv.slice(2)
  const live = args[0] === '--live'
  const ids = live ? args.slice(1) : Object.keys(hashes)
  if ((!live && args.length) || !ids.length || new Set(ids).size !== ids.length ||
      ids.some(id => !Object.hasOwn(hashes, id))) {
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
