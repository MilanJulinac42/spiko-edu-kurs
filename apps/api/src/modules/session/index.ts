import Elysia, { t } from 'elysia'
import { and, eq, gt, isNull } from 'drizzle-orm'
import { db } from '../../db/client'
import { passwordResetTokens, profiles, users } from '../../db/schema'
import { env } from '../../env'
import { auth } from '../../middleware/auth'
import { clearSessionCookie, readToken, sessionCookie, signSession, verifySession } from '../../services/auth-token'
import { sendEmail } from '../../services/email'
import {
  createSession,
  deviceLabel,
  revokeAllSessions,
  revokeSession,
} from '../../services/session-guard'

/**
 * Sopstveni auth: registracija, prijava, odjava, reset lozinke.
 * Sesija = JWT u httpOnly cookie-ju + red u `user_sessions` (vidi session-guard).
 */

const RESET_TTL_MS = 60 * 60 * 1000 // 1 sat

const Email = t.String({ format: 'email', maxLength: 254 })
const Password = t.String({ minLength: 8, maxLength: 200 })

const normalizeEmail = (e: string) => e.trim().toLowerCase()

const hashPassword = (p: string) => Bun.password.hash(p, { algorithm: 'argon2id' })
const verifyPassword = (p: string, h: string) => Bun.password.verify(p, h).catch(() => false)
// Za konstantno vreme odgovora kad korisnik ne postoji
const DUMMY_HASH = await hashPassword('dummy-password-for-timing')

async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return Buffer.from(buf).toString('hex')
}

/** Jednostavan in-memory limiter (jedan API proces na serveru). */
const attempts = new Map<string, { count: number; resetAt: number }>()
function tooMany(key: string, max: number, windowMs: number) {
  const now = Date.now()
  const a = attempts.get(key)
  if (!a || a.resetAt < now) {
    attempts.set(key, { count: 1, resetAt: now + windowMs })
    return false
  }
  a.count++
  return a.count > max
}
setInterval(() => {
  const now = Date.now()
  for (const [k, v] of attempts) if (v.resetAt < now) attempts.delete(k)
}, 10 * 60 * 1000).unref?.()

function clientIp(headers: Record<string, string | undefined>) {
  return headers['x-forwarded-for']?.split(',')[0]?.trim() || headers['x-real-ip'] || 'local'
}

async function startSession(
  set: { headers: Record<string, unknown> },
  user: { id: string; email: string },
  ua: string | undefined,
) {
  const sessionId = await createSession(user.id, deviceLabel(ua))
  const token = await signSession({ userId: user.id, email: user.email, sessionId })
  set.headers['set-cookie'] = sessionCookie(token)
}

export const sessionModule = new Elysia({ prefix: '/auth' })
  .post(
    '/register',
    async ({ body, headers, set, status }) => {
      if (tooMany(`reg:${clientIp(headers)}`, 10, 60 * 60 * 1000)) {
        return status(429, { error: 'Previše pokušaja. Probaj ponovo kasnije.' })
      }
      const email = normalizeEmail(body.email)
      const [exists] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1)
      if (exists) return status(409, { error: 'Nalog sa ovim email-om već postoji.' })

      const passwordHash = await hashPassword(body.password)
      const user = await db.transaction(async (tx) => {
        const [u] = await tx.insert(users).values({ email, passwordHash }).returning({ id: users.id, email: users.email })
        await tx.insert(profiles).values({ id: u!.id, fullName: body.fullName?.trim() || null })
        return u!
      })
      await startSession(set, user, headers['user-agent'])
      return { ok: true }
    },
    {
      body: t.Object({
        email: Email,
        password: Password,
        fullName: t.Optional(t.String({ maxLength: 200 })),
      }),
    },
  )
  .post(
    '/login',
    async ({ body, headers, set, status }) => {
      const email = normalizeEmail(body.email)
      if (
        tooMany(`login:${email}`, 10, 15 * 60 * 1000) ||
        tooMany(`login-ip:${clientIp(headers)}`, 30, 15 * 60 * 1000)
      ) {
        return status(429, { error: 'Previše pokušaja prijave. Probaj ponovo za 15 minuta.' })
      }
      const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1)
      const ok = await verifyPassword(body.password, user?.passwordHash ?? DUMMY_HASH)
      if (!user || !ok) return status(401, { error: 'Pogrešan email ili lozinka.' })

      // Nalozi preneti iz Supabase-a imaju bcrypt hash ($2a$/$2b$) — pri prvoj
      // uspešnoj prijavi ga zamenjujemo argon2id hash-om (korisnik ništa ne primećuje).
      if (user.passwordHash.startsWith('$2')) {
        await db
          .update(users)
          .set({ passwordHash: await hashPassword(body.password), updatedAt: new Date() })
          .where(eq(users.id, user.id))
          .catch((e) => console.error('[auth] rehash failed', e))
      }

      await startSession(set, user, headers['user-agent'])
      return { ok: true }
    },
    { body: t.Object({ email: t.String({ maxLength: 254 }), password: t.String({ maxLength: 200 }) }) },
  )
  .post('/logout', async ({ headers, set }) => {
    const token = readToken(headers)
    if (token) {
      try {
        const { sessionId } = await verifySession(token)
        await revokeSession(sessionId)
      } catch {
        /* nevažeći token — samo obriši cookie */
      }
    }
    set.headers['set-cookie'] = clearSessionCookie()
    return { ok: true }
  })
  .post(
    '/forgot',
    async ({ body, headers }) => {
      const email = normalizeEmail(body.email)
      // Uvek isti odgovor — ne otkrivamo da li nalog postoji
      if (tooMany(`forgot:${email}`, 3, 60 * 60 * 1000) || tooMany(`forgot-ip:${clientIp(headers)}`, 10, 60 * 60 * 1000)) {
        return { ok: true }
      }
      const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1)
      if (user) {
        const raw = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url')
        await db.insert(passwordResetTokens).values({
          userId: user.id,
          tokenHash: await sha256(raw),
          expiresAt: new Date(Date.now() + RESET_TTL_MS),
        })
        const link = `${env.APP_URL}/reset?token=${raw}`
        await sendEmail({
          to: email,
          subject: 'Reset lozinke — Spiko Edu',
          html: `<p>Zdravo,</p>
<p>Stigao je zahtev za reset lozinke na Spiko Edu nalogu. Klikni na link da postaviš novu lozinku:</p>
<p><a href="${link}">${link}</a></p>
<p>Link važi 1 sat. Ako zahtev nije poslat sa ovog naloga, slobodno ignoriši ovaj mejl.</p>`,
        }).catch((e) => console.error('[auth] reset mail failed', e))
      }
      return { ok: true }
    },
    { body: t.Object({ email: t.String({ maxLength: 254 }) }) },
  )
  .post(
    '/reset',
    async ({ body, headers, set, status }) => {
      const tokenHash = await sha256(body.token)
      const [row] = await db
        .select()
        .from(passwordResetTokens)
        .where(
          and(
            eq(passwordResetTokens.tokenHash, tokenHash),
            isNull(passwordResetTokens.usedAt),
            gt(passwordResetTokens.expiresAt, new Date()),
          ),
        )
        .limit(1)
      if (!row) return status(400, { error: 'Link je istekao ili je već iskorišćen. Zatraži novi.' })

      const passwordHash = await hashPassword(body.password)
      const [user] = await db.transaction(async (tx) => {
        await tx.update(passwordResetTokens).set({ usedAt: new Date() }).where(eq(passwordResetTokens.id, row.id))
        return tx
          .update(users)
          .set({ passwordHash, updatedAt: new Date() })
          .where(eq(users.id, row.userId))
          .returning({ id: users.id, email: users.email })
      })
      if (!user) return status(400, { error: 'Nalog više ne postoji.' })

      await revokeAllSessions(user.id)
      await startSession(set, user, headers['user-agent'])
      return { ok: true }
    },
    { body: t.Object({ token: t.String({ maxLength: 200 }), password: Password }) },
  )

/** Izmene naloga za ulogovanog korisnika (montira se pod /me). */
export const accountModule = new Elysia({ prefix: '/me' })
  .use(auth)
  .post(
    '/password',
    async ({ user, body, status }) => {
      const [u] = await db.select().from(users).where(eq(users.id, user.userId)).limit(1)
      if (!u || !(await verifyPassword(body.currentPassword, u.passwordHash))) {
        return status(400, { error: 'Trenutna lozinka nije tačna.' })
      }
      await db
        .update(users)
        .set({ passwordHash: await hashPassword(body.newPassword), updatedAt: new Date() })
        .where(eq(users.id, user.userId))
      // Ostali uređaji se odjavljuju, ovaj ostaje prijavljen
      await revokeAllSessions(user.userId, user.sessionId)
      return { ok: true }
    },
    { body: t.Object({ currentPassword: t.String({ maxLength: 200 }), newPassword: Password }) },
  )
  .post(
    '/email',
    async ({ user, body, set, status }) => {
      const [u] = await db.select().from(users).where(eq(users.id, user.userId)).limit(1)
      if (!u || !(await verifyPassword(body.password, u.passwordHash))) {
        return status(400, { error: 'Lozinka nije tačna.' })
      }
      const email = normalizeEmail(body.newEmail)
      const [taken] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1)
      if (taken && taken.id !== user.userId) return status(409, { error: 'Taj email već koristi drugi nalog.' })

      await db.update(users).set({ email, updatedAt: new Date() }).where(eq(users.id, user.userId))
      // Novi token sa novim email-om, ista sesija
      const token = await signSession({ userId: user.userId, email, sessionId: user.sessionId })
      set.headers['set-cookie'] = sessionCookie(token)
      return { ok: true, email }
    },
    { body: t.Object({ newEmail: Email, password: t.String({ maxLength: 200 }) }) },
  )
