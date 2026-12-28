import { createVercelHandler } from '../server/vercel-handler.js'

export function createApiDispatchHandler(handler = createVercelHandler()) {
  return async function dispatch(req, res) {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`)
    const route = url.searchParams.get('__route')
      ?? (typeof req.query?.__route === 'string' ? req.query.__route : null)
    if (route !== null) {
      url.pathname = `/api/${route.replace(/^\/+/, '')}`
      url.searchParams.delete('__route')
      req.url = `${url.pathname}${url.search}`
    }
    await handler(req, res)
  }
}

export default createApiDispatchHandler()
