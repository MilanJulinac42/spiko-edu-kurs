# Deploy Spiko Edu Kurs — Hetzner + Neon

Sve tri aplikacije rade na **jednom Hetzner serveru** (Docker Compose), ispred njih je **Caddy** (reverse proxy + automatski HTTPS). Baza je **Neon** Postgres. Video/audio ostaju na **Bunny**-ju, DNS na **Loopia**-i.

```
                 ┌──────────── Hetzner server ────────────┐
kurs.spikoedu.rs ─┤                                         │
admin.spikoedu.rs ┤  Caddy :443 ─┬─ web   (Next.js :3000)  │
api.spikoedu.rs ──┤              ├─ admin (Next.js :3000)  │
                  │              └─ api   (Bun :4000) ─────┼──► Neon Postgres
                  └─────────────────────────────────────────┘
```

> `spikoedu.rs` (`@` zapis) = postojeći landing → **ne diramo**.

Fajlovi: `deploy/docker-compose.yml`, `deploy/Caddyfile`, `deploy/*.Dockerfile`, `deploy/.env.example`, `deploy/setup-server.sh`, `.github/workflows/deploy.yml`.

---

## 📊 Progress tracker

- [ ] **1. Neon** — projekat + connection stringovi
- [ ] **2. Server** — `setup-server.sh` (Docker, firewall, swap, deploy korisnik, kod)
- [ ] **3. `deploy/.env`** — tajne popunjene na serveru
- [ ] **4. Loopia DNS** — 3 A zapisa na IP servera
- [ ] **5. Prvo pokretanje** — `docker compose up -d --build`, HTTPS izdat
- [ ] **6. Admin nalog** — registracija + `role='admin'`
- [ ] **7. Seed / sadržaj** — seed kurs ili ručni unos
- [ ] **8. Auto-deploy** — GitHub Actions secrets
- [ ] **9. Bunny webhook** — produkcioni URL
- [ ] **10. Smoke test**

---

## 1. Neon

1. [console.neon.tech](https://console.neon.tech) → **New Project** → region **AWS Europe Central 1 (Frankfurt)** (najbliže Hetzner Falkenštajnu/Nirnbergu).
2. **Connect** → kopiraj dva stringa:
   - **Pooled** (host sadrži `-pooler`) → `DATABASE_URL`
   - **Direct** (bez `-pooler`) → `DATABASE_URL_DIRECT` (samo za migracije)
3. Oba moraju imati `?sslmode=require`.

Šema se pravi **automatski** pri prvom startu API kontejnera (`src/db/migrate.ts` primenjuje `apps/api/drizzle/*`). Nema ručnog SQL-a.

---

## 2. Server

Preporuka: **CX32** (4 vCPU / 8 GB) ili bar **CX22** (2 vCPU / 4 GB — skript dodaje 2 GB swap-a jer Next build zna da pojede RAM). Ubuntu 24.04, lokacija Falkenstein/Nuremberg.

```bash
scp deploy/setup-server.sh root@<IP>:~
ssh root@<IP> bash setup-server.sh
```

Skript: instalira Docker, uključi `ufw` (samo 22/80/443), doda swap, napravi korisnika `deploy` (u `docker` grupi), klonira repo u `/opt/spikoedu`.

---

## 3. `deploy/.env`

```bash
ssh deploy@<IP>
cd /opt/spikoedu
cp deploy/.env.example deploy/.env
nano deploy/.env
```

Obavezno popuni:

| Promenljiva | Odakle |
|---|---|
| `DATABASE_URL`, `DATABASE_URL_DIRECT` | Neon (korak 1) |
| `AUTH_JWT_SECRET` | `openssl rand -base64 48` — **nova** vrednost za produkciju |
| `AUTH_COOKIE_DOMAIN` | `.spikoedu.rs` (već upisano) |
| `BUNNY_*` | Bunny dashboard (isto kao ranije) |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` | ⚠️ API trenutno **ne startuje bez `OPENAI_API_KEY`** |
| `EMAIL_API_KEY` | Resend — bez njega reset lozinke ne stiže mejlom (link ide samo u log) |

`chmod 600 deploy/.env` — fajl se nikad ne commituje (`.gitignore`).

---

## 4. Loopia DNS

Loopia → **Domains** → `spikoedu.rs` → **DNS Editor**. Obriši stare CNAME-ove (Vercel/Railway) i dodaj:

| Type | Name | Value | TTL |
|---|---|---|---|
| A | `kurs` | `<IP servera>` | 3600 |
| A | `admin` | `<IP servera>` | 3600 |
| A | `api` | `<IP servera>` | 3600 |

(+ AAAA zapisi sa IPv6 adresom servera, ako želiš IPv6.) **`@` zapis za landing ostaje netaknut.**

```bash
nslookup kurs.spikoedu.rs
```

---

## 5. Prvo pokretanje

Kad DNS pokazuje na server:

```bash
cd /opt/spikoedu
docker compose -f deploy/docker-compose.yml up -d --build
docker compose -f deploy/docker-compose.yml logs -f api caddy
```

- `api` log: `[migrate] done` pa `[api] http://localhost:4000`
- `caddy` log: `certificate obtained successfully` za sva 3 domena

```bash
curl https://api.spikoedu.rs/health      # {"ok":true}
curl https://api.spikoedu.rs/keepalive   # {"ok":true,"db":true}
```

Prvi build traje ~5–10 min (dve Next aplikacije).

---

## 6. Admin nalog

1. Registruj se na `https://kurs.spikoedu.rs/register`.
2. U Neon **SQL Editor**-u:
   ```sql
   update profiles set role = 'admin'
   where id = (select id from users where email = 'tvoj@email.rs');
   ```
3. Prijavi se na `https://admin.spikoedu.rs` (isti nalog — cookie važi za ceo `.spikoedu.rs`).

---

## 7. Sadržaj

Baza je nova (stari Supabase podaci se **ne** prenose). Opcije:
- seed nemačkog A1 kursa:
  ```bash
  docker compose -f deploy/docker-compose.yml exec api bun run src/seed/german-a1.ts
  ```
- ili ručni unos kroz admin.

---

## 8. Auto-deploy (GitHub Actions)

`.github/workflows/deploy.yml` na svaki push na `main`: SSH → `git reset --hard origin/main` → `docker compose up -d --build` → `/health` provera.

1. Lokalno napravi ključ samo za deploy: `ssh-keygen -t ed25519 -f spiko-deploy -N ""`
2. Javni ključ (`spiko-deploy.pub`) dodaj na serveru u `/home/deploy/.ssh/authorized_keys`.
3. GitHub repo → **Settings → Secrets and variables → Actions**:
   - `HETZNER_HOST` = IP servera
   - `HETZNER_USER` = `deploy`
   - `HETZNER_SSH_KEY` = sadržaj privatnog `spiko-deploy` fajla
4. **Actions → Deploy (Hetzner) → Run workflow** za probu.

---

## 9. Bunny webhook

Bunny → **Stream library → Settings → Webhook URL**: `https://api.spikoedu.rs/webhooks/bunny` → **Send test webhook**.

---

## 10. Smoke test (incognito)

- [ ] `https://kurs.spikoedu.rs` → landing
- [ ] `/register` → nov nalog → dashboard
- [ ] Odjava → `/dashboard` vraća na `/login`
- [ ] `/forgot` → mejl stiže → `/reset?token=…` → nova lozinka radi
- [ ] Podešavanja → promena lozinke (traži trenutnu)
- [ ] `https://admin.spikoedu.rs` → admin login → izmena kursa → „Sačuvano"
- [ ] Lekcija sa videom igra (Bunny)
- [ ] Highlight reči → prevod

---

## 🔧 Operativa

```bash
cd /opt/spikoedu
docker compose -f deploy/docker-compose.yml ps
docker compose -f deploy/docker-compose.yml logs -f --tail=100 api
docker compose -f deploy/docker-compose.yml restart api
```

**Rollback:** `git reset --hard <stari-commit> && docker compose -f deploy/docker-compose.yml up -d --build`. Neon ima **point-in-time restore** (Branches → Restore) za bazu.

**Nova migracija:** izmeni `apps/api/src/db/schema.ts` → `npm run db:generate` → commit `apps/api/drizzle/*` → deploy (primeni se sama pri startu).

## 🔧 Troubleshooting

**Login prođe, ali odmah vraća na `/login`**
→ `AUTH_JWT_SECRET` nije isti za api i web/admin (u compose-u svi čitaju isti iz `deploy/.env` — proveri da nije prazan), ili `AUTH_COOKIE_DOMAIN` nije `.spikoedu.rs`.

**„Failed to fetch" / CORS**
→ `FRONTEND_ORIGIN` mora imati oba domena, comma-separated, sa `https://`.

**Caddy ne dobija sertifikat**
→ DNS još ne pokazuje na server, ili su portovi 80/443 zatvoreni (`ufw status`).

**Build pukne sa „Killed" / OOM**
→ server ima premalo RAM-a; proveri swap (`swapon --show`) ili uzmi CX32.

**Video ne igra**
→ `BUNNY_CDN_HOSTNAME` i `BUNNY_TOKEN_AUTH_KEY`; token potpis zavisi od tačnog hostname-a.

---

## 📌 Roadmap posle deploy-a

| Prioritet | Stavka | Detalj |
|---|---|---|
| **Odmah** | **Resend domen** | Verifikuj `spikoedu.rs` u Resend-u, upiši `EMAIL_API_KEY` — bez toga reset lozinke ne stiže. |
| **Aneks** | **Zakazivanje časova** | Google Calendar (Emin) + Zoom link. |
| **Kasnije** | **Raiffeisen naplata** | `https://api.spikoedu.rs/payments/callback` (HMAC). NIKAD Stripe. |
| **Kasnije** | **Whisper transkript** | OpenAI ključ već postoji. |
| **Faza „ko zna koja"** | **Google OAuth login** | `GOOGLE_*` env. |
| **Kad krene naplata** | **Staging baza** | Neon branch `staging` za testiranje. |
