import { join } from 'node:path'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { z } from 'zod'
import { seed } from './seed'
import { bootstrap } from './bootstrap'
async function run() {
  const command = z.enum(['migrate', 'seed', 'bootstrap']).parse(process.argv[2])
  const url = z.url({ protocol: /^postgres(ql)?$/ }).parse(process.env.DATABASE_URL)
  const db = drizzle(url)
  try {
    if (command === 'migrate')
      await migrate(db, { migrationsFolder: join(import.meta.dirname, '../migrations') })
    if (command === 'seed') await seed(db, z.uuid().optional().parse(process.argv[3]))
    if (command === 'bootstrap') await bootstrap(db, process.env)
  } finally {
    await db.$client.end()
  }
}
run().catch(() => {
  console.error(
    'Database operation failed. Check command, configuration, migrations, constraints and bootstrap prerequisites.',
  )
  process.exitCode = 1
})
