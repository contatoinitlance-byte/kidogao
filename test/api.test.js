import assert from 'node:assert/strict'
import { test } from 'node:test'
import { api } from '../src/api.js'

test('api explains when the server returns a non-JSON response', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => new Response('<!doctype html>', {
    status: 200,
    headers: { 'Content-Type': 'text/html' },
  })

  try {
    await assert.rejects(
      api('/api/customers', { method: 'POST', body: { email: 'user@example.com' } }),
      /A API não retornou JSON \(HTTP 200\).*\/api\/customers/,
    )
  } finally {
    globalThis.fetch = originalFetch
  }
})
