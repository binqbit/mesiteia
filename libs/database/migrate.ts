import { openDatabase, mode, migrate } from './store'
async function main() {
  const db = await openDatabase()
  try {
    await migrate(db, mode())
  } finally {
    await db.close()
  }
}
main().catch(() => {
  console.error(
    'Database setup failed. Verify the connection and storage mode.',
  )
  process.exitCode = 1
})
