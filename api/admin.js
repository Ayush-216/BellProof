import { maxPdfBytes } from '../intake/index.js'
import express from 'express'
import { z } from 'zod'
import { directiveIds } from './ai/directives.js'
import { createPreview } from './preview.js'
import { StoreError } from './errors.js'

const sample = z.strictObject({ sampleId: z.enum(directiveIds) })
const cloudPreview = z.union([
  sample,
  z.strictObject({ uploadId: z.uuid() }),
])
const uploadRequest = z.strictObject({
  size: z.int().positive().max(maxPdfBytes),
  contentType: z.literal('application/pdf'),
})
const publication = z.strictObject({ draftId: z.uuid(), baseRevision: z.int().positive() })
const resetBody = z.strictObject({})
const json = express.json({ limit: '8kb', inflate: false })
const multipart = express.raw({
  type: 'multipart/form-data', limit: maxPdfBytes + 64 * 1024, inflate: false
})

function badRequest(res, message, code = 'INVALID_REQUEST') {
  return res.status(400).json({ code, message })
}

function tooLarge(res) {
  return res.status(413).json({ code: 'PAYLOAD_TOO_LARGE', message: 'Request too large. PDF limit is 15 MiB.' })
}

// Parse only after Cedar has approved the caller and Express has limited the
// actual body size. File names and MIME types never establish document identity.
async function upload(req) {
  if (!Buffer.isBuffer(req.body)) return null
  try {
    const response = new Response(req.body, { headers: { 'Content-Type': req.get('Content-Type') } })
    const form = await response.formData()
    const file = form.get('file')
    if ([...form.keys()].length !== 1 || !(file instanceof File) || !file.size) return null
    return file
  } catch {
    return null
  }
}

export function createAdminRoutes({ store, ingest, cloudUploads }) {
  const preview = createPreview({ store, ingest })
  return {
    history: async (_req, res) => res.json(await store.history()),
    uploads: cloudUploads
      ? [json, async (req, res) => {
          const input = uploadRequest.safeParse(req.body)
          if (!input.success) {
            return badRequest(res, 'Send the PDF size and application/pdf content type.', 'INVALID_UPLOAD')
          }
          return res.status(201).json(await cloudUploads.createUpload({
            actorSub: res.locals.user.sub,
            size: input.data.size,
          }))
        }]
      : undefined,
    preview: [json, multipart, async (req, res) => {
      const actorSub = res.locals.user.sub
      if (cloudUploads) {
        if (req.is('multipart/form-data')) {
          return badRequest(res, 'Upload the PDF directly to private storage, then preview its upload ID.', 'DIRECT_UPLOAD_REQUIRED')
        }
        const input = cloudPreview.safeParse(req.body)
        if (!input.success) {
          return badRequest(res, 'Choose one approved sample ID or upload ID.', 'INVALID_SAMPLE')
        }
        const bytes = input.data.sampleId
          ? await cloudUploads.sampleBytes(input.data.sampleId)
          : await cloudUploads.uploadBytes({ uploadId: input.data.uploadId, actorSub })
        const result = await preview({ bytes, actorSub })
        await cloudUploads.markUsed(input.data.uploadId)
        return res.json(result)
      }
      if (req.is('multipart/form-data')) {
        const file = await upload(req)
        if (!file) return badRequest(res, 'Upload exactly one nonempty file in the file field.')
        if (file.size > maxPdfBytes) return tooLarge(res)
        return res.json(await preview({ bytes: Buffer.from(await file.arrayBuffer()), actorSub }))
      }
      const input = sample.safeParse(req.body)
      if (!input.success) return badRequest(res, 'Choose one approved sample ID.', 'INVALID_SAMPLE')
      return res.json(await preview({ ...input.data, actorSub }))
    }],
    publish: [json, async (req, res) => {
      const input = publication.safeParse(req.body)
      if (!input.success) return badRequest(res, 'Send only the draft ID and its base revision.')
      return res.json(await store.publish({ ...input.data, actor: res.locals.user.username }))
    }],
    reset: [json, async (req, res) => {
      if (!resetBody.safeParse(req.body).success) return badRequest(res, 'Send an empty JSON object to reset.')
      return res.json(await store.reset(res.locals.user.username))
    }]
  }
}

export function apiError(error, req, res, next) {
  if (res.headersSent) return next(error)
  const requestId = res.locals.requestId
  if (res.locals.logger) {
    res.locals.logger({
      event: 'api_error',
      requestId,
      method: req.method,
      path: req.path,
      code: error.code ?? error.type ?? 'INTERNAL_ERROR',
      role: res.locals.user?.role ?? 'anonymous',
    })
  }
  if (error.type === 'entity.too.large') return tooLarge(res)
  if (['entity.parse.failed', 'request.size.invalid', 'encoding.unsupported', 'charset.unsupported'].includes(error.type)) {
    return badRequest(res, 'Invalid or unsupported request body.')
  }
  if (error instanceof StoreError) {
    const status = {
      STALE_DRAFT: 409,
      OUT_OF_ORDER: 409,
      DRAFT_NOT_FOUND: 404,
      UPLOAD_NOT_FOUND: 404,
      UPLOAD_EXPIRED: 409,
      FORBIDDEN: 403,
      INVALID_SAMPLE: 400,
      REVIEW_REQUIRED: 422,
      UNAVAILABLE: 503,
    }[error.code]
    if (status) return res.status(status).json({ code: error.code, message: error.message })
  }
  if (error.code === 'REVIEW_REQUIRED' && res.locals.user?.role === 'admin') {
    if (error.failure === 'timeout') {
      return res.status(504).json({ code: 'TIMEOUT', message: 'Document extraction timed out.' })
    }
    if (error.failure === 'unavailable') {
      return res.status(503).json({ code: 'UNAVAILABLE', message: 'Document extraction is unavailable.' })
    }
    return res.status(422).json({ code: error.code, message: error.message, report: error.report })
  }
  return res.status(500).json({ code: 'INTERNAL_ERROR', message: 'Could not process the request.' })
}
