import Elysia from 'elysia'
import { eq } from 'drizzle-orm'
import { db } from '../db/client'
import { profiles } from '../db/schema'
import type { Role } from '@spiko/shared'
import { readToken, verifySession } from '../services/auth-token'
import { checkSession } from '../services/session-guard'

export type AuthContext = {
  userId: string
  email: string | null
  role: Role
  sessionId: string
}

class HttpError extends Error {
  constructor(public statusCode: number, message: string) {
    super(message)
  }
}

export const auth = new Elysia({ name: 'auth' })
  .error({ HttpError })
  .onError(({ error, set }) => {
    if (error instanceof HttpError) {
      set.status = error.statusCode
      return { error: error.message }
    }
  })
  .resolve(async ({ headers }) => {
    const token = readToken(headers)
    if (!token) throw new HttpError(401, 'missing session')

    let claims
    try {
      claims = await verifySession(token)
    } catch {
      throw new HttpError(401, 'invalid token')
    }

    // Odjava / izbacivanje sa drugog uređaja (anti password-sharing)
    if ((await checkSession(claims.userId, claims.sessionId)) === 'revoked') {
      throw new HttpError(401, 'session_revoked')
    }

    let role: Role = 'student'
    const [row] = await db
      .select({ role: profiles.role })
      .from(profiles)
      .where(eq(profiles.id, claims.userId))
      .limit(1)
    if (row?.role) role = row.role as Role

    const user: AuthContext = {
      userId: claims.userId,
      email: claims.email || null,
      role,
      sessionId: claims.sessionId,
    }
    return { user }
  })
  .as('scoped')
