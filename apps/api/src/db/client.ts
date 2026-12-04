import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { env } from '../env'
import * as schema from './schema'

/**
 * Postgres pool — Neon.
 *
 * DATABASE_URL = Neon **pooled** konekcija (host sa `-pooler`, `?sslmode=require`).
 * Neon pooler je PgBouncer u transaction mode-u → `prepare: false` je obavezno.
 * Migracije idu preko DATABASE_URL_DIRECT (host bez `-pooler`), vidi drizzle.config.ts.
 *
 * API je jedan dugoživući proces na Hetzneru, pa je pool od 10 sasvim dovoljan.
 * Neon compute može da se uspava posle neaktivnosti — prvi upit posle toga traje
 * ~0.5s duže, connect_timeout to pokriva.
 */
const queryClient = postgres(env.DATABASE_URL, {
  max: 10,
  prepare: false,
  idle_timeout: 30,
  max_lifetime: 30 * 60,
  connect_timeout: 15,
})

export const db = drizzle(queryClient, { schema })
export type DB = typeof db
