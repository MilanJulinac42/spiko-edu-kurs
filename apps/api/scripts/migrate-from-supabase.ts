/**
 * Jednokratni prenos podataka: Supabase → Neon.
 *
 *   SOURCE_DATABASE_URL=<supabase>  DATABASE_URL_DIRECT=<neon direct> \
 *     bun run scripts/migrate-from-supabase.ts [--dry-run] [--force]
 *
 * - Ciljna šema mora već postojati (`bun run db:migrate`).
 * - auth.users → users (isti UUID, email lowercase, bcrypt hash iz Supabase-a —
 *   login ga prihvata i pri prvoj prijavi menja u argon2id).
 * - Sve public tabele → iste tabele u Neon-u, redosledom stranih ključeva,
 *   samo kolone koje postoje u obe baze. Redovi idu kao JSON
 *   (json_populate_recordset), pa jsonb/nizovi/datumi prolaze bez konverzije.
 * - ON CONFLICT DO NOTHING — skripta može bezbedno da se ponovi.
 * - Redovi koji krše FK (npr. „siroče" bez korisnika) se preskaču i prijave.
 * - Bez --force odbija da radi ako ciljna `users` tabela nije prazna.
 */
import postgres from 'postgres'

const DRY = process.argv.includes('--dry-run')
const FORCE = process.argv.includes('--force')
const BATCH = 500

const strip = (s?: string) => (s ?? '').trim().replace(/^"|"$/g, '')
const SRC_URL = strip(process.env.SOURCE_DATABASE_URL)
const DST_URL = strip(process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL)
if (!SRC_URL || !DST_URL) {
  console.error('Potrebni su SOURCE_DATABASE_URL i DATABASE_URL_DIRECT')
  process.exit(1)
}

const src = postgres(SRC_URL, { max: 1, prepare: false, connect_timeout: 30 })
const dst = postgres(DST_URL, { max: 1, prepare: false, connect_timeout: 30 })

/** Ne prenosimo: nove auth tabele, stare Supabase sesije (nevažeće) i drizzle meta. */
const SKIP = new Set(['users', 'password_reset_tokens', 'user_sessions', '__drizzle_migrations'])

async function columns(sql: postgres.Sql, schema: string, table: string) {
  const rows = await sql<{ column_name: string }[]>`
    select column_name from information_schema.columns
    where table_schema = ${schema} and table_name = ${table} order by ordinal_position`
  return rows.map((r) => r.column_name)
}

/** Topološki redosled ciljnih tabela po stranim ključevima (roditelji prvi). */
async function tableOrder(): Promise<string[]> {
  const tables = (
    await dst<{ t: string }[]>`
      select table_name t from information_schema.tables
      where table_schema = 'public' and table_type = 'BASE TABLE'`
  ).map((r) => r.t)
  const deps = await dst<{ child: string; parent: string }[]>`
    select distinct tc.table_name child, ccu.table_name parent
    from information_schema.table_constraints tc
    join information_schema.constraint_column_usage ccu
      on ccu.constraint_name = tc.constraint_name and ccu.table_schema = tc.table_schema
    where tc.constraint_type = 'FOREIGN KEY' and tc.table_schema = 'public'`
  const parents = new Map(tables.map((t) => [t, new Set<string>()]))
  for (const d of deps) if (d.child !== d.parent) parents.get(d.child)?.add(d.parent)
  const order: string[] = []
  const seen = new Set<string>()
  const visit = (t: string, stack: Set<string>) => {
    if (seen.has(t) || stack.has(t)) return
    stack.add(t)
    for (const p of parents.get(t) ?? []) visit(p, stack)
    stack.delete(t)
    seen.add(t)
    order.push(t)
  }
  for (const t of tables.sort()) visit(t, new Set())
  return order
}

/**
 * Ubaci batch; `rows` su JSON tekstovi redova koje je napravila IZVORNA baza
 * (row_to_json) — vrednosti nikad ne prolaze kroz JS tipove, pa se ne gubi
 * preciznost (npr. mikrosekunde u timestamptz). Ako batch pukne (FK/NOT NULL),
 * probaj red po red.
 */
async function insertRows(table: string, cols: string[], rows: string[]) {
  const colList = cols.map((c) => `"${c}"`).join(', ')
  const stmt = `insert into public."${table}" (${colList})
    select ${colList} from json_populate_recordset(null::public."${table}", $1::text::json)
    on conflict do nothing`
  let inserted = 0
  const failed: string[] = []
  try {
    const res = await dst.unsafe(stmt, [`[${rows.join(',')}]`])
    inserted += res.count
  } catch {
    for (const row of rows) {
      try {
        const res = await dst.unsafe(stmt, [`[${row}]`])
        inserted += res.count
      } catch (e) {
        const id = (JSON.parse(row) as Record<string, unknown>).id ?? '?'
        failed.push(`${id}: ${(e as Error).message.slice(0, 120)}`)
      }
    }
  }
  return { inserted, failed }
}

async function copyTable(table: string, srcSchema = 'public') {
  const srcCols = await columns(src, srcSchema, table)
  const dstCols = await columns(dst, 'public', table)
  if (!srcCols.length) {
    console.log(`  ${table.padEnd(26)} — nema u izvoru, preskačem`)
    return
  }
  const cols = dstCols.filter((c) => srcCols.includes(c))
  const dropped = srcCols.filter((c) => !dstCols.includes(c))
  const total = (await src.unsafe(`select count(*)::int n from ${srcSchema}."${table}"`))[0]!.n as number
  const orderBy = srcCols.includes('created_at') ? 'order by created_at' : ''
  let inserted = 0
  const failed: string[] = []
  for (let off = 0; off < total; off += BATCH) {
    const rows = await src.unsafe<{ j: string }[]>(
      `select row_to_json(t)::text j from (
         select ${cols.map((c) => `"${c}"`).join(', ')} from ${srcSchema}."${table}" ${orderBy} offset ${off} limit ${BATCH}
       ) t`,
    )
    if (DRY) continue
    const r = await insertRows(table, cols, rows.map((x) => x.j))
    inserted += r.inserted
    failed.push(...r.failed)
  }
  const note = dropped.length ? `  (izostavljene kolone: ${dropped.join(', ')})` : ''
  console.log(`  ${table.padEnd(26)} izvor ${String(total).padStart(6)}  preneto ${String(inserted).padStart(6)}${failed.length ? `  PRESKOČENO ${failed.length}` : ''}${note}`)
  for (const f of failed.slice(0, 5)) console.log(`      ↳ ${f}`)
  if (failed.length > 5) console.log(`      ↳ … još ${failed.length - 5}`)
}

// ── 0. Provere ──
const [{ n: existing }] = await dst<{ n: number }[]>`select count(*)::int n from public.users`
if (existing > 0 && !FORCE && !DRY) {
  console.error(`Ciljna baza već ima ${existing} korisnika. Pokreni sa --force da nastaviš (ON CONFLICT DO NOTHING).`)
  process.exit(1)
}
console.log(DRY ? '== DRY RUN — ništa se ne upisuje ==' : '== Prenos Supabase → Neon ==')

// ── 1. Korisnici ──
const authUsers = await src<{ id: string; email: string; bcrypt: boolean; j: string }[]>`
  select t.id::text id, t.email, t.password_hash like '$2%' bcrypt, row_to_json(t)::text j from (
    select id, lower(trim(email)) email, coalesce(encrypted_password, '') password_hash,
           created_at, coalesce(updated_at, created_at) updated_at
    from auth.users
    where email is not null and deleted_at is null
  ) t
  order by t.created_at`
const seenEmails = new Set<string>()
const userRows = authUsers.filter((u) => {
  if (seenEmails.has(u.email)) {
    console.log(`  ! duplikat email-a ${u.email} (id ${u.id}) — preskačem`)
    return false
  }
  seenEmails.add(u.email)
  return true
})
const noPw = userRows.filter((u) => !u.bcrypt).length
let uInserted = 0
const uFailed: string[] = []
if (!DRY) {
  for (let i = 0; i < userRows.length; i += BATCH) {
    const r = await insertRows(
      'users',
      ['id', 'email', 'password_hash', 'created_at', 'updated_at'],
      userRows.slice(i, i + BATCH).map((u) => u.j),
    )
    uInserted += r.inserted
    uFailed.push(...r.failed)
  }
}
console.log(`  ${'users (auth.users)'.padEnd(26)} izvor ${String(authUsers.length).padStart(6)}  preneto ${String(uInserted).padStart(6)}${uFailed.length ? `  PRESKOČENO ${uFailed.length}` : ''}`)
if (noPw) console.log(`      ↳ ${noPw} naloga bez bcrypt lozinke — moraće „Zaboravljena lozinka"`)
for (const f of uFailed.slice(0, 5)) console.log(`      ↳ ${f}`)

// ── 2. Ostale tabele ──
const srcTables = new Set(
  (
    await src<{ t: string }[]>`
      select table_name t from information_schema.tables
      where table_schema = 'public' and table_type = 'BASE TABLE'`
  ).map((r) => r.t),
)
const order = (await tableOrder()).filter((t) => !SKIP.has(t))
for (const t of order) await copyTable(t)

const notInTarget = [...srcTables].filter((t) => !order.includes(t) && !SKIP.has(t))
if (notInTarget.length) console.log(`\nTabele iz izvora koje NE postoje u Neon-u (nisu prenete): ${notInTarget.join(', ')}`)

await src.end()
await dst.end()
console.log('\nGotovo.')
