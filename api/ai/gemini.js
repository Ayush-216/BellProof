import { reviewError } from './validation.js'

const string = { type: 'string' }
const schema = {
  type: 'object',
  required: ['id', 'date', 'rules'],
  properties: {
    id: string, date: string,
    rules: {
      type: 'array',
      items: {
        type: 'object',
        required: ['grades', 'mode', 'page', 'note'],
        properties: {
          grades: { type: 'array', items: { type: 'integer' } },
          mode: { type: 'string', enum: ['online_only', 'in_person', 'hybrid_where_feasible', 'inherit'] },
          page: { type: 'integer' },
          note: { type: 'string', description: 'Verbatim excerpt, including original OCR errors and punctuation.' },
          ref: { type: 'string', description: 'Only for inherit. Numeric circular suffix.' }
        }
      }
    }
  }
}

export function geminiProvider(env, request) {
  const key = env.GEMINI_API_KEY?.trim()
  const model = env.GEMINI_MODEL_ID ?? 'gemini-3.1-flash-lite'
  if (!key || !/^gemini-[a-z0-9.-]+$/.test(model)) {
    throw new Error('Check GEMINI_API_KEY and GEMINI_MODEL_ID.')
  }
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent'
  return async ({ pages, instructions, signal, onUsage }) => {
    let data
    try {
      const response = await request(url, {
        method: 'POST', signal, redirect: 'error',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: instructions }] },
          contents: [{ role: 'user', parts: [{ text: JSON.stringify(pages) }] }],
          generationConfig: {
            temperature: 0, maxOutputTokens: 1200,
            responseMimeType: 'application/json', responseJsonSchema: schema
          }
        })
      })
      if (!response.ok) throw reviewError('Gemini HTTP ' + response.status + '.', [408, 504].includes(response.status) ? 'timeout' : 'unavailable')
      data = await response.json()
    } catch (error) {
      if (error.code === 'REVIEW_REQUIRED') throw error
      throw reviewError(signal.aborted ? 'Gemini timeout.' : 'Gemini request failed.', signal.aborted ? 'timeout' : 'unavailable')
    }
    const usage = data?.usageMetadata
    onUsage({ inputTokens: usage?.promptTokenCount, outputTokens: usage?.candidatesTokenCount })
    const candidate = data?.candidates?.[0]
    const parts = candidate?.content?.parts
    if (candidate?.finishReason !== 'STOP' || parts?.length !== 1 || !parts[0]?.text) {
      throw reviewError('Incomplete or blocked Gemini response.')
    }
    return parts[0].text
  }
}
