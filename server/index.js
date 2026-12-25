import { createApplication } from './application.js'

const production = process.argv.includes('--production')
if (production) process.env.NODE_ENV = 'production'

try {
  const app = await createApplication({ mode: production ? 'production' : 'development' })
  const port = Number(process.env.PORT || 5173)
  app.server.listen(port, '0.0.0.0', () => {
    console.log(`Kidogão disponível na porta ${port}`)
  })

  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, async () => {
      await app.close()
      process.exit(0)
    })
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
