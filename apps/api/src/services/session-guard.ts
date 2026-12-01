import { and, desc, eq, inArray } from 'drizzle-orm'
import { db } from '../db/client'
import { userSessions } from '../db/schema'
import { env } from '../env'

/**
 * Serverske sesije + anti password-sharing.
 *
 * Svaki login pravi red u `user_sessions` (`sid` ide u JWT). Zahtev prolazi samo
 * ako red postoji i nije `revoked` — tako odjava i izbacivanje sa drugog uređaja
 * odmah važe, iako je JWT još potpisano validan.
 *
 * MAX_ACTIVE_SESSIONS = 1 (jedna sesija), 2 (telefon+laptop, default), 0 (bez limita).
 * Nova sesija preko limita → najstarija se `revoked` → izbačena na sledećem zahtevu.
 */
const MAX = Number(env.MAX_ACTIVE_SESSIONS) || 0
const TOUCH_INTERVAL_MS = 5 * 60 * 1000 // ne piši lastSeen češće od 5 min

export type SessionCheck = 'ok' | 'revoked'

/** Napravi novu sesiju pri loginu/registraciji i izbaci najstarije preko limita. */
export async function createSession(userId: string, deviceInfo: string | null): Promise<string> {
  const sessionId = crypto.randomUUID()
  await db.insert(userSessions).values({ userId, sessionId, deviceInfo })

  if (MAX) {
    const active = await db
      .select({ id: userSessions.id })
      .from(userSessions)
      .where(and(eq(userSessions.userId, userId), eq(userSessions.revoked, false)))
      .orderBy(desc(userSessions.lastSeenAt))
    const toRevoke = active.slice(MAX).map((r) => r.id)
    if (toRevoke.length) {
      await db.update(userSessions).set({ revoked: true }).where(inArray(userSessions.id, toRevoke))
    }
  }
  return sessionId
}

/** Proveri da li je sesija živa; usput osveži `lastSeenAt`. */
export async function checkSession(userId: string, sessionId: string): Promise<SessionCheck> {
  const [row] = await db
    .select({
      id: userSessions.id,
      userId: userSessions.userId,
      revoked: userSessions.revoked,
      lastSeenAt: userSessions.lastSeenAt,
    })
    .from(userSessions)
    .where(eq(userSessions.sessionId, sessionId))
    .limit(1)

  if (!row || row.revoked || row.userId !== userId) return 'revoked'
  if (Date.now() - row.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
    await db.update(userSessions).set({ lastSeenAt: new Date() }).where(eq(userSessions.id, row.id))
  }
  return 'ok'
}

export async function revokeSession(sessionId: string) {
  await db.update(userSessions).set({ revoked: true }).where(eq(userSessions.sessionId, sessionId))
}

/** Izbaci sve sesije korisnika (npr. posle reseta lozinke), osim opcione `keep`. */
export async function revokeAllSessions(userId: string, keep?: string) {
  const rows = await db
    .select({ id: userSessions.id, sessionId: userSessions.sessionId })
    .from(userSessions)
    .where(and(eq(userSessions.userId, userId), eq(userSessions.revoked, false)))
  const ids = rows.filter((r) => r.sessionId !== keep).map((r) => r.id)
  if (ids.length) {
    await db.update(userSessions).set({ revoked: true }).where(inArray(userSessions.id, ids))
  }
}

/** Sažmi user-agent na kratak opis uređaja za prikaz. */
export function deviceLabel(ua: string | undefined | null): string | null {
  if (!ua) return null
  const s = ua.slice(0, 200)
  const os = /Windows/.test(s) ? 'Windows' : /iPhone|iPad|iOS/.test(s) ? 'iOS' : /Android/.test(s) ? 'Android' : /Mac/.test(s) ? 'macOS' : /Linux/.test(s) ? 'Linux' : '?'
  const br = /Edg/.test(s) ? 'Edge' : /Chrome/.test(s) ? 'Chrome' : /Firefox/.test(s) ? 'Firefox' : /Safari/.test(s) ? 'Safari' : '?'
  return `${br} · ${os}`
}
