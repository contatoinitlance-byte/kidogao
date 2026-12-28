import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import { createVercelHandler } from '../server/vercel-handler.js'

test('Vercel handler waits until the application finishes its response', async () => {
  const server = new EventEmitter()
  server.on('request', (_req, res) => {
    setImmediate(() => res.end())
  })

  const handler = createVercelHandler(async () => ({ server }))
  const res = new EventEmitter()
  let finished = false
  res.setHeader = () => {}
  res.end = () => {
    finished = true
    res.emit('finish')
  }

  await handler({ headers: {} }, res)
  assert.equal(finished, true)
})
