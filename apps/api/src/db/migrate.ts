import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'
import { env } from '../env'

// Migracije idu direktno (bez PgBouncer-a) ako je DATABASE_URL_DIRECT postavljen.
const sql = postgres(process.env.DATABASE_URL_DIRECT || env.DATABASE_URL, { max: 1, prepare: false })
const db = drizzle(sql)

await migrate(db, { migrationsFolder: './drizzle' })
await sql.end()
console.log('[migrate] done')
