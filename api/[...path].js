import { createApplication } from '../server/application.js'

let applicationPromise

export default async function handler(req, res) {
  try {
    if (!applicationPromise) {
      applicationPromise = createApplication({ mode: 'production' }).catch((error) => {
        applicationPromise = undefined
        throw error
      })
    }
    const application = await applicationPromise
    application.server.emit('request', req, res)
  } catch (error) {
    console.error(error)
    res.statusCode = 500
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.end(JSON.stringify({ error: 'Erro interno do servidor.' }))
  }
}
