import { createApplication } from '../server/application.js'

export function createVercelHandler(createApp = () => createApplication({ mode: 'production' })) {
  let applicationPromise

  return async function handler(req, res) {
    try {
      if (!applicationPromise) {
        applicationPromise = createApp().catch((error) => {
          applicationPromise = undefined
          throw error
        })
      }
      const application = await applicationPromise
      const responseFinished = new Promise((resolve) => {
        res.once('finish', resolve)
        res.once('close', resolve)
      })
      application.server.emit('request', req, res)
      await responseFinished
    } catch (error) {
      console.error(error)
      res.statusCode = 500
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.end(JSON.stringify({ error: 'Erro interno do servidor.' }))
    }
  }
}

export default createVercelHandler()
