import express from 'express'
import helmet from 'helmet'

export function createApp({ readBoard, source }) {
  const app = express()
  app.use(helmet())
  app.disable('etag')

  app.get('/api/board', async (req, res) => {
    res.set('Cache-Control', 'no-store')

    // Local demo roles only. Cedar policies follow in step 3.
    const role = req.get('X-Demo-Role')
    if (role !== 'admin' && role !== 'parent') {
      return res.status(403).json({
        code: 'FORBIDDEN',
        message: 'Choose a parent or admin demo role.'
      })
    }

    const board = await readBoard()
    res.set('X-Board-Source', source)
    res.json(board)
  })

  app.use((req, res) => {
    res.status(404).json({ code: 'NOT_FOUND', message: 'Unknown API route.' })
  })

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error)
    console.error('Request failed:', error.message)
    res.status(500).json({
      code: 'INTERNAL_ERROR',
      message: 'Could not load the advisory.'
    })
  })

  return app
}
