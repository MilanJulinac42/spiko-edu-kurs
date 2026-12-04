# CLAUDE.md — Spiko Edu codebase context

Lightweight context fajl koji svaka AI sesija učita pri pokretanju u root-u repo-a.

## Project

**Spiko Edu** je SaaS za onlajn učenje stranih jezika (početno: nemački, engleski). Tržište je Srbija — UI je **na srpskom**. Tehnička dokumentacija u kodu i komentari mogu biti na srpskom ili engleskom.

## Arhitektura (monorepo)

- `apps/web` — studentska web aplikacija + marketing landing (Next.js 15 App Router)
- `apps/admin` — administratorski panel (Next.js 15)
- `apps/api` — backend (Bun + Elysia + Drizzle ORM)
- `packages/shared` — deljeni TS tipovi (exercise payload, CEFR konstante)

## Stack

- **Frontend:** Next.js 15 (App Router), Tailwind v4, SWR, dnd-kit, TipTap
- **Backend:** Bun runtime, Elysia framework, Eden type-safe klijent
- **Baza:** Neon Postgres preko Drizzle ORM (migracije u `apps/api/drizzle`, primenjuju se automatski pri startu API-ja)
- **Auth:** sopstveni (`apps/api/src/modules/session`) — argon2id lozinke, HS256 JWT u httpOnly cookie-ju `spiko_session` (domen `.spikoedu.rs`), sesije u `user_sessions`
- **Video:** Bunny Stream (TUS upload, HLS playback)
- **AI:** Anthropic Claude Haiku 4.5 za tutor / quick lookup / explain wrong

## ⚠️ Critical conventions

### Rodno-neutralno pisanje (srpski UI)
**Ne znamo pol korisnika i ne tražimo ga.** Sav UI copy mora biti rodno-neutralan.

| ❌ LOŠE | ✅ DOBRO |
|---|---|
| Završila si lekciju | Lekcija završena |
| Pogodio si! | Tačno! |
| Dobrodošla nazad | Pozdrav opet 👋 |
| Spreman da progovoriš? | Vreme je da progovoriš |
| Otključala si X značaka | Otključano: X značaka |
| Zaboravila si lozinku? | Zaboravljena lozinka? |
| Setila si se? | Lozinka je tu? |
| Nastavi gde si stao | Nastavi učenje |

**Pravila:**
- **Akcije → imperativ:** Pokreni, Sačuvaj, Pošalji, Probaj
- **Status → pasiv / impersonal:** Sačuvano, Tačno, Lekcija završena, Otključano
- **Naslovi → glagolska imenica:** Nastavak učenja, Završetak kursa, Snimanje napretka
- **Vokativ je OK:** "Milane, …" je gender-neutral u srpskom
- **NIKAD ne koristi:** "Završio/Završila", "Pogodio/Pogodila", "Mogao bi/Mogla bi", "Bio/Bila", "Sjajan si/Sjajna si"
- **AI tutor** (Claude system prompt) ima eksplicitno gender-neutral pravilo

### Payment processor — RAIFFEISEN, NIKAD Stripe
Sav budući kod za naplatu ide preko **Raiffeisen Bank payment gateway-a** (form-redirect ka banci + HMAC callback). Stripe se NE pominje, NE planira, NE predlaže.

### Authorship
Milan Julinac (JM-IT preduzetnik) je **jedini autor**. U commit porukama **NIKAD** ne dodaj `Co-Authored-By` tag ili sličan.

### .env fajlovi se NIKAD ne commituju
Svi tajni ključevi (Neon URL, AUTH_JWT_SECRET, Bunny API key, Anthropic API key) ostaju samo lokalno / u `deploy/.env` na serveru.

## Brand

- **Primary:** zelena `#86c440` (i tamno-zelena `#5e9e2e`)
- **Secondary:** plava `#3e8fd0`
- **Ink:** `#1a2738` (umesto crne)
- **Fontovi:** Plus Jakarta Sans (body) + Sora (display)
- **Admin tema:** topla biskvit-bela pozadina (`#f7f8f5`)

## Pokretanje (lokalno)

```bash
# API (Bun + Elysia, port 4000)
cd apps/api && bun run dev

# Student web (Next.js, port 3000)
cd apps/web && npm run dev

# Admin (Next.js, port 3001)
cd apps/admin && npm run dev
```

`AUTH_JWT_SECRET` mora biti isti u `apps/api/.env`, `apps/web/.env.local` i `apps/admin/.env.local`.

## Out of scope (eksplicitno nije deo isporuke)

Trenutna isporuka NE uključuje niže. **Sertifikat PDF — NEĆE biti izdavanja sertifikata** (trajna odluka, ne aneks).

Ostalo su **buduće faze / posebni aneksi ugovora**, po prioritetu:

| Prioritet | Stavka | Napomena |
|---|---|---|
| **Uskoro** (pre javnog lansiranja) | **Email — Resend** | Brendiran transakcioni mejl (`spikoedu.rs`). Resend klijent je već u `services/email.ts` (reset lozinke) — treba samo verifikovati domen u Resend-u i postaviti `EMAIL_API_KEY`. |
| **Aneks** | **Zakazivanje časova** | Ema drži termine na **Google Calendar**, pozive preko **Zoom-a**. Feature = booking + sync sa kalendarom + Zoom link. Zaseban veći posao. |
| **Kasnije** | **Raiffeisen naplata** | Form-redirect + HMAC callback (`/payments/callback`). NIKAD Stripe. |
| **Kasnije** | **Whisper transkript** | OpenAI ključ već postoji. |
| **Faza „ko zna koja"** | **Google OAuth login** | Zasebno od Calendar-a. `GOOGLE_*` env. |

Deploy: sve na **Hetzner** serveru (Docker Compose + Caddy, `deploy/`) + **Neon** baza + **Loopia** DNS — vidi `DEPLOY.md`.
