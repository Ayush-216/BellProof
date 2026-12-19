import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { preparePages } from './validation.js'

// Test only the public originals. Never send arbitrary files from a teammate's computer.
const hashes = {
  '1054': 'dd7d73b3fae5b458f83d54ec80e305abfe29f26328a4b76d096c41a9c181e2d6',
  '1056': '39ad67574de71dc6d58eb243463ed80ab4cb8eebf1a25d073a0230acc0294d95',
  '1071': '7ddfe60495ee784fd0ce44b7fb917e2f4225cec0ffc237602af7d24ec86784fb'
}

export async function readDirective(id) {
  if (!Object.hasOwn(hashes, id)) throw new Error('Unknown public circular.')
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

export const directiveIds = Object.keys(hashes)
