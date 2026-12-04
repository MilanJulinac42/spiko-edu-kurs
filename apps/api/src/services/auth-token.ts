import { SignJWT, jwtVerify } from 'jose'
import { env } from '../env'

/**
 * Session JWT (HS256) u httpOnly cookie-ju.
 *
 * Cookie se postavlja na roditeljski domen (`.spikoedu.rs`) pa ga vide i
 * `kurs.` i `admin.` Next middleware-i (verifikuju potpis istom tajnom), a
 * browser ga šalje API-ju uz `credentials: 'include'`. SameSite=Lax je dovoljan
 * jer su sva tri poddomena isti "site".
 */
export const SESSION_COOKIE = 'spiko_session'
const ISSUER = 'spiko-api'

const secret = new TextEncoder().encode(env.AUTH_JWT_SECRET ?? '')
if (!env.AUTH_JWT_SECRET || env.AUTH_JWT_SECRET.length < 32) {
  console.warn('[auth] AUTH_JWT_SECRET nije postavljen ili je kraći od 32 karaktera!')
}

const SESSION_DAYS = Number(env.AUTH_SESSION_DAYS) || 30
export const SESSION_MAX_AGE = SESSION_DAYS * 24 * 60 * 60

export type SessionClaims = { userId: string; email: string; sessionId: string }

export async function signSession(c: SessionClaims): Promise<string> {
  return new SignJWT({ email: c.email, sid: c.sessionId })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(c.userId)
    .setIssuer(ISSUER)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_DAYS}d`)
    .sign(secret)
}

export async function verifySession(token: string): Promise<SessionClaims> {
  const { payload } = await jwtVerify(token, secret, { issuer: ISSUER, algorithms: ['HS256'] })
  if (!payload.sub || typeof payload.sid !== 'string') throw new Error('bad claims')
  return { userId: payload.sub, email: String(payload.email ?? ''), sessionId: payload.sid }
}

const secure = env.APP_URL.startsWith('https://')

function cookieAttrs(maxAge: number) {
  const parts = [`Path=/`, `Max-Age=${maxAge}`, 'HttpOnly', 'SameSite=Lax']
  if (secure) parts.push('Secure')
  if (env.AUTH_COOKIE_DOMAIN) parts.push(`Domain=${env.AUTH_COOKIE_DOMAIN}`)
  return parts.join('; ')
}

export function sessionCookie(token: string) {
  return `${SESSION_COOKIE}=${token}; ${cookieAttrs(SESSION_MAX_AGE)}`
}

export function clearSessionCookie() {
  return `${SESSION_COOKIE}=; ${cookieAttrs(0)}`
}

/** Izvuci token iz `Cookie` headera ili `Authorization: Bearer`. */
export function readToken(headers: Record<string, string | undefined>): string | null {
  const bearer = headers.authorization
  if (bearer?.startsWith('Bearer ')) return bearer.slice(7)
  const cookie = headers.cookie
  if (!cookie) return null
  for (const part of cookie.split(';')) {
    const [k, ...v] = part.trim().split('=')
    if (k === SESSION_COOKIE) return v.join('=') || null
  }
  return null
}
