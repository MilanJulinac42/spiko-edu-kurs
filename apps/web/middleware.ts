import { jwtVerify } from 'jose'
import { NextResponse, type NextRequest } from 'next/server'

const PROTECTED_PREFIXES = ['/dashboard', '/courses', '/settings', '/progress', '/ponavljanje']
// /forgot i /reset su dostupni svima (reset radi preko tokena iz mejla)
const AUTH_ROUTES = ['/login', '/register']

const SESSION_COOKIE = 'spiko_session'
const secret = new TextEncoder().encode(process.env.AUTH_JWT_SECRET ?? '')

/**
 * Brza provera potpisa session JWT-a (isti AUTH_JWT_SECRET kao API).
 * Opoziv sesije (odjava na drugom uređaju) proverava API na svakom zahtevu.
 */
async function hasValidSession(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE)?.value
  if (!token) return false
  try {
    await jwtVerify(token, secret, { issuer: 'spiko-api', algorithms: ['HS256'] })
    return true
  } catch {
    return false
  }
}

export async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname
  const isProtected = PROTECTED_PREFIXES.some((p) => path.startsWith(p))
  const isAuthRoute = AUTH_ROUTES.some((p) => path.startsWith(p))
  if (!isProtected && !isAuthRoute) return NextResponse.next()

  const authed = await hasValidSession(req)

  if (isProtected && !authed) {
    const url = req.nextUrl.clone()
    url.pathname = '/login'
    url.searchParams.set('next', path)
    return NextResponse.redirect(url)
  }
  // Ne preusmeravaj ako je korisnik baš izbačen (cookie još postoji dok se ne odjavi)
  if (isAuthRoute && authed && !req.nextUrl.searchParams.has('reason')) {
    const url = req.nextUrl.clone()
    url.pathname = '/dashboard'
    url.search = ''
    return NextResponse.redirect(url)
  }
  return NextResponse.next()
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
