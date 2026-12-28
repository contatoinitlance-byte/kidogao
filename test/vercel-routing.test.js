import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createApiDispatchHandler } from '../api/index.js'

test('Vercel dispatch restores nested API paths and preserves query parameters', async () => {
  let forwardedUrl
  const dispatch = createApiDispatchHandler(async (req) => {
    forwardedUrl = req.url
  })

  await dispatch({
    url: '/api/index?__route=customer%2Forders&status=open',
    headers: { host: 'kidogao.vercel.app' },
  }, {})

  assert.equal(forwardedUrl, '/api/customer/orders?status=open')
})

test('Vercel dispatch uses the route from parsed function query when needed', async () => {
  let forwardedUrl
  const dispatch = createApiDispatchHandler(async (req) => {
    forwardedUrl = req.url
  })

  await dispatch({
    url: '/api/index?status=open',
    query: { __route: 'customer/orders' },
    headers: { host: 'kidogao.vercel.app' },
  }, {})

  assert.equal(forwardedUrl, '/api/customer/orders?status=open')
})
