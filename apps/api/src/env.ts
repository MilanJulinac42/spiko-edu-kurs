import { t } from 'elysia'

const EnvSchema = t.Object({
  PORT: t.String({ default: '4000' }),
  FRONTEND_ORIGIN: t.String(),

  DATABASE_URL: t.String(),

  // Sopstveni auth — HS256 tajna (min 32 nasumična karaktera, `openssl rand -base64 48`).
  // ISTA vrednost mora biti i u web/admin env-u (Next middleware verifikuje cookie).
  AUTH_JWT_SECRET: t.String(),
  // Domen session cookie-ja. Produkcija: `.spikoedu.rs` (deli se između kurs/admin/api).
  // Lokalno prazno (localhost cookie važi za sve portove).
  AUTH_COOKIE_DOMAIN: t.String({ default: '' }),
  // Trajanje sesije u danima.
  AUTH_SESSION_DAYS: t.String({ default: '30' }),
  // Javni URL student aplikacije — za linkove u mejlovima (reset lozinke).
  APP_URL: t.String({ default: 'http://localhost:3000' }),

  BUNNY_API_KEY: t.String(),
  BUNNY_LIBRARY_ID: t.String(),
  BUNNY_CDN_HOSTNAME: t.String(),
  BUNNY_TOKEN_AUTH_KEY: t.String(),

  // Bunny Storage (audio file hosting) — odvojen servis od Bunny Stream
  BUNNY_STORAGE_ZONE_NAME: t.String({ default: '' }),
  BUNNY_STORAGE_PASSWORD: t.String({ default: '' }),
  BUNNY_STORAGE_CDN_HOSTNAME: t.String({ default: '' }),
  // Storage region — 'de' (Falkenstein), 'ny' (New York), 'la' (LA), itd.
  // Prazno = main (Falkenstein default endpoint)
  BUNNY_STORAGE_REGION: t.String({ default: '' }),

  GOOGLE_CLIENT_ID: t.String(),
  GOOGLE_CLIENT_SECRET: t.String(),
  GOOGLE_REDIRECT_URI: t.String(),

  ANTHROPIC_API_KEY: t.String(),
  // Haiku — jeftin/brz, za dugačke chat razgovore (AI tutor)
  ANTHROPIC_MODEL: t.String({ default: 'claude-haiku-4-5-20251001' }),
  // Sonnet — tačniji, za precizne zadatke: objašnjenje greške, generisanje kursa.
  ANTHROPIC_MODEL_SMART: t.String({ default: 'claude-sonnet-5' }),

  // OpenAI — brz/jeftin word lookup (prevod reči u lekciji)
  OPENAI_API_KEY: t.String({ default: '' }),
  OPENAI_MODEL: t.String({ default: 'gpt-4o-mini' }),

  // Zoom Server-to-Server OAuth — pravljenje sastanaka za zakazane časove.
  ZOOM_ACCOUNT_ID: t.String({ default: '' }),
  ZOOM_CLIENT_ID: t.String({ default: '' }),
  ZOOM_CLIENT_SECRET: t.String({ default: '' }),
  // Email Zoom naloga koji hostuje pozive (sastanak se pravi u ime tog korisnika).
  ZOOM_HOST_EMAIL: t.String({ default: '' }),

  // Anti password-sharing: max broj aktivnih uređaja/sesija po nalogu.
  // 1 = jedna sesija (najstroze), 2 = telefon+laptop (default). Nova preko limita
  // izbaci najstariju. Prazno/0 = isključeno (bez ograničenja).
  MAX_ACTIVE_SESSIONS: t.String({ default: '2' }),

  // Resend (resend.com) API ključ. Prazno = mejl se ne šalje, link se loguje u konzolu.
  EMAIL_API_KEY: t.String({ default: '' }),
  EMAIL_FROM: t.String({ default: 'Spiko Edu <no-reply@spikoedu.rs>' }),
})

function parse() {
  const raw = process.env as Record<string, string | undefined>
  const missing: string[] = []
  const out: Record<string, string> = {}
  for (const key of Object.keys(EnvSchema.properties)) {
    const v = raw[key]
    const prop = (EnvSchema.properties as Record<string, { default?: string }>)[key]
    if (v === undefined || v === '') {
      if (prop?.default !== undefined) out[key] = prop.default
      else missing.push(key)
    } else {
      out[key] = v
    }
  }
  if (missing.length) {
    console.warn(`[env] missing: ${missing.join(', ')}`)
  }
  return out as Record<keyof typeof EnvSchema.properties, string>
}

export const env = parse()
export const PORT = Number(env.PORT ?? 4000)
