import { jwtVerify } from 'jose'
import { NextResponse, type NextRequest } from 'next/server'

const PUBLIC_PATHS = ['/login', '/_next', '/favicon.ico']

const SESSION_COOKIE = 'spiko_session'
const secret = new TextEncoder().encode(process.env.AUTH_JWT_SECRET ?? '')

export async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname
  if (PUBLIC_PATHS.some((p) => path.startsWith(p))) {
    return NextResponse.next()
  }

  const token = req.cookies.get(SESSION_COOKIE)?.value
  let authed = false
  if (token) {
    try {
      await jwtVerify(token, secret, { issuer: 'spiko-api', algorithms: ['HS256'] })
      authed = true
    } catch {
      /* nevažeći / istekao */
    }
  }

  if (!authed) {
    const url = req.nextUrl.clone()
    url.pathname = '/login'
    url.searchParams.set('next', path)
    return NextResponse.redirect(url)
  }

  // Role provera ide kroz backend (/me vraća role).
  // Frontend layout dodatno blokira ne-admin korisnike sa lepom porukom.
  return NextResponse.next()
}

export const config = {
  // Statički fajlovi iz public/ (logo itd.) moraju proći bez sesije — next/image
  // ih na self-hosted serveru dohvata internim zahtevom bez cookie-ja.
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
}
