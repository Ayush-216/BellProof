import express from 'express'
import helmet from 'helmet'
import { authorize } from './middleware/authorize.js'

function unavailable(req, res) {
  res.status(501).json({ code: 'NOT_IMPLEMENTED', message: 'This operation is not enabled yet.' })
}

export function createApp({ readBoard, source, adminRoutes = {} }) {
  const app = express()
  app.use(helmet())
  app.disable('etag')

  app.get('/api/board', authorize('read'), async (req, res) => {
    const board = await readBoard()
    res.set('X-Board-Source', source)
    res.json(board)
  })

  for (const action of ['preview', 'publish', 'reset']) {
    app.post(`/api/${action}`, authorize(action), adminRoutes[action] ?? unavailable)
  }

  app.use((req, res) => {
    res.status(404).json({ code: 'NOT_FOUND', message: 'Unknown API route.' })
  })

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error)
    console.error('Request failed:', error.message)
    res.status(500).json({
      code: 'INTERNAL_ERROR',
      message: 'Could not process the request.'
    })
  })

  return app
}
