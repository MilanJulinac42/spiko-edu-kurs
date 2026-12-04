# Deploy Spiko Edu Kurs — Hetzner + Neon

Sve tri aplikacije rade na **jednom Hetzner serveru** (Docker Compose), ispred njih je **Caddy** (reverse proxy + automatski HTTPS). Baza je **Neon** Postgres. Video/audio ostaju na **Bunny**-ju, DNS na **Loopia**-i.

```
GitHub push ──► GitHub Actions ──► ghcr.io (api / web / admin image-i)
                                         │  (server povlači na svaka 2 min)
                 ┌──────────── Hetzner „spiko" (CPX02, Nirnberg) ─┐
kurs.spikoedu.rs ─┤                                                │
admin.spikoedu.rs ┤  Caddy :443 ─┬─ web   (Next.js :3000)         │
api.spikoedu.rs ──┤              ├─ admin (Next.js :3000)         │
                  │              └─ api   (Bun :4000) ────────────┼──► Neon Postgres (Frankfurt)
                  └────────────────────────────────────────────────┘
```

> `spikoedu.rs` (`@`) i `www` = postojeći landing → **ne diramo**.

## Trenutno stanje (decembar 2026)

| Šta | Gde |
|---|---|
| Server | Hetzner projekat **spiko**, server **spiko**, CPX02 (1 vCPU / 1 GB + 2 GB swap), `178.104.49.54`, Ubuntu 26.04 |
| Kod na serveru | `/opt/spikoedu` (korisnik `deploy`), tajne u `/opt/spikoedu/deploy/.env` (chmod 600) |
| Baza | Neon projekat **spiko-edu** (AWS Frankfurt) — podaci preneti iz Supabase-a 04.12.2026. |
| DNS (Loopia) | `kurs`, `admin`, `api` → A `178.104.49.54`, TTL 600 |
| HTTPS | Caddy, Let's Encrypt — automatski izdaje i obnavlja |
| Auto-deploy | grana iz `DEPLOY_BRANCH` u `/etc/systemd/system/spiko-update.service` (trenutno `hetzner-neon-auth`, posle merge-a → `main`) |

Fajlovi: `deploy/docker-compose.yml`, `deploy/Caddyfile`, `deploy/*.Dockerfile`, `deploy/update.sh`, `deploy/setup-server.sh`, `deploy/.env.example`, `.github/workflows/deploy.yml`.

---

## Kako radi deploy

1. Push na `main` (ili `hetzner-neon-auth`) → **GitHub Actions** builduje 3 image-a i šalje ih na `ghcr.io/milanjulinac42/spiko-edu-{api,web,admin}` (`:latest` + `:<sha>`). Ne treba nijedan secret — koristi se `GITHUB_TOKEN`. Paketi su javni (kao i repo), pa server povlači bez tokena.
2. Na serveru **`spiko-update.timer`** na svaka 2 min pokreće `deploy/update.sh`: `git reset` na granu (compose/Caddyfile), `docker compose pull`, `up -d` (restartuje samo izmenjeno).
3. API pri startu primenjuje nove migracije (`src/db/migrate.ts`), pa server.

`NEXT_PUBLIC_*` vrednosti se ugrađuju u build (vidi `env:` u workflow-u). `BUNNY_LIBRARY_ID` je GitHub repo **variable**.

> Next build ne može na serveru sa 1 GB RAM-a — zato build ide u Actions.

---

## Operativa

```bash
ssh root@178.104.49.54
cd /opt/spikoedu
docker compose -f deploy/docker-compose.yml ps
docker compose -f deploy/docker-compose.yml logs -f --tail=100 api
systemctl list-timers spiko-update.timer          # kad je poslednji/sledeći update
journalctl -u spiko-update.service -n 50          # log update-a
sudo -u deploy bash deploy/update.sh              # ručni update odmah
```

**Rollback:** `IMAGE_TAG=<sha> docker compose -f deploy/docker-compose.yml up -d` (svaki build ima i `:<sha>` tag). Neon ima **point-in-time restore** (Branches → Restore).

**Nova migracija:** izmeni `apps/api/src/db/schema.ts` → `npm run db:generate` → commit `apps/api/drizzle/*` → push (primeni se sama pri startu API-ja).

**Izmena tajni:** uredi `/opt/spikoedu/deploy/.env` → `docker compose -f deploy/docker-compose.yml up -d`. Za `NEXT_PUBLIC_*` treba nov build (izmena workflow-a).

**Admin nalog:** u Neon SQL Editor-u
```sql
update profiles set role = 'admin' where id = (select id from users where email = 'neko@email.rs');
```

---

## Novi server od nule

1. Hetzner: Ubuntu, SSH ključ, x86. `scp deploy/setup-server.sh root@<IP>:~ && ssh root@<IP> "DEPLOY_BRANCH=main bash setup-server.sh"` — Docker, ufw (22/80/443), 2 GB swap, korisnik `deploy`, repo u `/opt/spikoedu`, systemd timer.
2. `scp deploy/.env root@<IP>:/opt/spikoedu/deploy/.env` → `chown deploy:deploy`, `chmod 600`.
3. `sudo -u deploy bash /opt/spikoedu/deploy/update.sh && systemctl enable --now spiko-update.timer`
4. Loopia DNS: `kurs`, `admin`, `api` → A na novi IP (CNAME prvo obrisati — Loopia ne dozvoljava oba).

---

## Migracija iz Supabase-a (urađeno 04.12.2026.)

`apps/api/scripts/migrate-from-supabase.ts` — prenosi `auth.users` → `users` (isti UUID, bcrypt hash) i sve `public` tabele (redosled po FK, JSON koji pravi izvorna baza → bez gubitka preciznosti, idempotentno). Preneto: 3 naloga, 4 kursa, 4 modula, 26 lekcija, 5 vežbi + napredak, beleške, bookmark-ovi, AI razgovori, nastavnici, termini. Provereno MD5 otiskom po tabeli — identično. Stare Supabase sesije nisu prenete → **svako se jednom ponovo prijavi istom lozinkom**; login tada tiho menja bcrypt hash u argon2id.

---

## Troubleshooting

**Login prođe, ali odmah vraća na `/login`** → `AUTH_JWT_SECRET` prazan/različit, ili `AUTH_COOKIE_DOMAIN` nije `.spikoedu.rs`.

**„Failed to fetch" / CORS** → `FRONTEND_ORIGIN` mora imati oba domena sa `https://`, comma-separated.

**Caddy ne dobija sertifikat** → DNS ne pokazuje na server ili su 80/443 zatvoreni (`ufw status`).

**Nova verzija se ne pojavljuje** → `gh run list` (da li je build prošao), pa `journalctl -u spiko-update.service -n 50` na serveru.

**Server spor / OOM** → `free -m`, `docker stats`; `mem_limit` po servisu je u compose-u. Ako zatreba, Hetzner „Rescale" na CPX12 (2 GB) bez reinstalacije.

---

## Preostalo / roadmap

| Prioritet | Stavka | Detalj |
|---|---|---|
| **Odmah** | **Merge u `main`** | Posle merge-a: na serveru `DEPLOY_BRANCH=main` u `spiko-update.service` + `systemctl daemon-reload`; iz workflow-a ukloniti granu `hetzner-neon-auth`. |
| **Odmah** | **Resend ključ** | DNS zapisi za Resend (`resend._domainkey`, `send`) već postoje; upiši `EMAIL_API_KEY` u `deploy/.env` — bez toga reset lozinke ne šalje mejl. |
| **Uskoro** | **Gašenje starog** | Supabase `spiko-edu` ponovo pauzirati; Vercel i Railway projekte ugasiti; TXT `_railway-verify.api` u Loopia-i obrisati. |
| **Aneks** | **Zakazivanje časova** | Google Calendar (Emin) + Zoom link. |
| **Kasnije** | **Raiffeisen naplata** | `https://api.spikoedu.rs/payments/callback` (HMAC). NIKAD Stripe. |
| **Kasnije** | **Whisper transkript** | OpenAI ključ već postoji. |
| **Faza „ko zna koja"** | **Google OAuth login** | `GOOGLE_*` env. |
