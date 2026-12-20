import { maxPdfBytes } from '../intake/index.js'
import express from 'express'
import { z } from 'zod'
import { directiveIds } from './ai/directives.js'
import { createPreview } from './preview.js'
import { StoreError } from './database/replay.js'
import { DocumentAccessError } from './documents/s3.js'

const sample = z.strictObject({ sampleId: z.enum(directiveIds) })
const uploaded=z.strictObject({uploadId:z.uuid()})
const uploadGrant = z.strictObject({
  size: z.int().min(1).max(maxPdfBytes),
  sha256: z.string().regex(/^[A-Za-z0-9+/]{43}=$/)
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

const principal = res => res.locals.user.subject ?? res.locals.user.username

export function createAdminRoutes({ store, ingest, documents }) {
  const preview = createPreview({ store, ingest })
  return {
    history: async (_req, res) => res.json(await store.history()),
    grantUpload: documents && [json, async(req,res)=>{
      const input=uploadGrant.safeParse(req.body)
      if (!input.success) {
        return badRequest(res, 'Send the PDF size and SHA-256 checksum. The maximum size is 15 MiB.', 'INVALID_UPLOAD')
      }
      const { size, sha256 } = input.data
      res.json(await documents.grantUpload(principal(res), size, sha256))
    }],
    preview: [json, ...(documents?[]:[multipart]), async (req, res) => {
      if (req.is('multipart/form-data')) {
        if(documents)return badRequest(res,'Use direct S3 upload for this environment.','DIRECT_UPLOAD_REQUIRED')
        const file = await upload(req)
        if (!file) return badRequest(res, 'Upload exactly one nonempty file in the file field.')
        if (file.size > maxPdfBytes) return tooLarge(res)
        return res.json(await preview({ bytes: Buffer.from(await file.arrayBuffer()), actor: principal(res) }))
      }
      if (documents && Object.hasOwn(req.body ?? {}, 'uploadId')) {
        const input=uploaded.safeParse(req.body)
        if(!input.success)return badRequest(res,'Send only the issued upload ID.','INVALID_UPLOAD')
        const actor=principal(res)
        return res.json(await preview({ uploadId: input.data.uploadId, actor }))
      }
      const input = sample.safeParse(req.body)
      if (!input.success) return badRequest(res, 'Choose one approved sample ID.', 'INVALID_SAMPLE')
      res.json(await preview({ ...input.data, actor: principal(res) }))
    }],
    publish: [json, async (req, res) => {
      const input = publication.safeParse(req.body)
      if (!input.success) return badRequest(res, 'Send only the draft ID and its base revision.')
      res.json(await store.publish({ ...input.data, actor: principal(res) }))
    }],
    reset: [json, async (req, res) => {
      if (!resetBody.safeParse(req.body).success) return badRequest(res, 'Send an empty JSON object to reset.')
      res.json(await store.reset(principal(res)))
    }]
  }
}

export function apiError(error, req, res, next) {
  if (res.headersSent) return next(error)
  if (error.type === 'entity.too.large') return tooLarge(res)
  if (['entity.parse.failed', 'request.size.invalid', 'encoding.unsupported', 'charset.unsupported'].includes(error.type)) {
    return badRequest(res, 'Invalid or unsupported request body.')
  }
  if(error instanceof DocumentAccessError) return res.status(error.status).json({code:error.code,message:error.message})
  if (error instanceof StoreError) {
    const status = { STALE_DRAFT: 409, OUT_OF_ORDER: 409, DRAFT_NOT_FOUND: 404, REVIEW_REQUIRED: 422 }[error.code]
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
  res.status(500).json({ code: 'INTERNAL_ERROR', message: 'Could not process the request.' })
}
