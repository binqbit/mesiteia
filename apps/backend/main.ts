import { start } from './server'

async function main() {
  const { origin, shutdown, mode } = await start()
  console.log('Mesiteia ' + mode + ' ready at ' + origin)
  process.once('SIGINT', shutdown)
  process.once('SIGTERM', shutdown)
}
main().catch((error) => {
  console.error(
    'Mesiteia startup failed. Check AI settings, port, database and mode.',
    error?.code ?? error?.name,
  )
  process.exit(1)
})
