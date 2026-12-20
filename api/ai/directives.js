import { readFile } from 'node:fs/promises'
import { identify, directiveIds } from '../../intake/reviewed.js'
import { preparePages } from './validation.js'

export { directiveIds }

export async function sampleBytes(id) {
  if (!directiveIds.includes(id)) throw new Error('Unknown public circular.')
  const bytes = await readFile(new URL('../../data/' + id + '.pdf', import.meta.url))
  if (identify(bytes)?.id !== id) throw new Error('PDF differs from the reviewed original. Use the team kit.')
  return bytes
}

export async function readDirective(id) {
  const { readDirectivePages } = await import('../../intake/pages.js')
  const pages = await readDirectivePages(await sampleBytes(id))
  return preparePages(pages)
}
