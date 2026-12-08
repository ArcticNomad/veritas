# Deploying Veritas to your own domains

Target: one Linux VPS (2 vCPU / 4 GB is enough for a department), three subdomains, automatic HTTPS.

```
veritas.example.com        → web app (students, instructors, landing)
admin.veritas.example.com  → admin console
api.veritas.example.com    → API + WebSockets
```

All three are served by **Caddy**, which gets and renews Let's Encrypt certificates automatically. The API, Postgres and Redis run as containers behind it.

## 1. Server
```bash
# Ubuntu 24.04
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER   # log out/in
sudo ufw allow 22,80,443/tcp && sudo ufw enable
```

## 2. DNS
At your registrar or Cloudflare, create **A records** pointing to the server IP:

| Name | Type | Value |
|---|---|---|
| `veritas` (or `@`) | A | `<server IP>` |
| `admin.veritas` | A | `<server IP>` |
| `api.veritas` | A | `<server IP>` |

If you use Cloudflare, start with the proxy **off** (grey cloud) so Caddy can issue certificates. You can turn it on afterwards with SSL mode "Full (strict)".

## 3. Configure
```bash
git clone <your repo> veritas && cd veritas/deploy
cp .env.example .env
for k in JWT_SECRET ADMIN_JWT_SECRET FACE_ENC_KEY POSTGRES_PASSWORD; do
  sed -i "s|^$k=.*|$k=$(openssl rand -hex 32)|" .env
done
nano .env          # set WEB_DOMAIN, ADMIN_DOMAIN, API_DOMAIN, ACME_EMAIL
```
> **Back up `FACE_ENC_KEY`.** Without it the stored face photos can't be decrypted.

## 4. Launch
```bash
docker compose up -d --build
docker compose logs -f api          # wait for "Face recognition models loaded"
docker compose exec api node src/cli/create-admin.js --email you@uni.edu --name "Your Name"
```
Open `https://admin.<domain>`, sign in and scan the 2FA QR code. Then approve your instructors as they register on `https://<domain>`.

Optional demo data: `docker compose exec api node src/db/seed.js`.

## 5. Updates
```bash
git pull && docker compose up -d --build     # migrations run automatically on API start
```
Or enable the commented `deploy` job in `.github/workflows/ci.yml` to deploy on every push to `main`.

## 6. Backups
The `backup` service writes a gzipped `pg_dump` to `deploy/backups/` every day and keeps 14 days. Copy that folder **and** the `uploads` volume off the server, for example with `rclone` to Google Drive or R2.
```bash
docker run --rm -v deploy_uploads:/u -v $PWD:/b alpine tar czf /b/uploads-$(date +%F).tgz -C /u .
```

## 7. Hardening checklist
- [ ] Restrict the admin panel by IP (see the commented block in `Caddyfile`) or put it behind Cloudflare Access.
- [ ] Set `FACE_MAX_CONCURRENT` to (CPU cores − 1).
- [ ] Turn on the TURN relay (below) so voice calls and live camera check-ins work on campus Wi-Fi and mobile data.
- [ ] Self-host the MediaPipe models (`npm run models` before building) if campus networks block Google's CDN.
- [ ] Monitor `https://api.<domain>/api/health` with an uptime service.

## Scaling out
| Load | Change |
|---|---|
| > ~500 concurrent students | `docker compose up -d --scale api=3`. Redis already shares Socket.IO events, and Caddy keeps polling clients sticky. |
| API replicas on several hosts | Move uploads to S3/R2 (replace the disk storage in `apps/api/src/lib/uploads.js`) and use managed Postgres. |
| Many simultaneous exam starts | Raise `FACE_MAX_CONCURRENT` on a bigger box, or run a separate API instance that only serves `/api/student/exams/*/verify-identity`. |

## Alternative: managed hosting
- **web + admin:** Cloudflare Pages / Vercel. Build command `npm run build -w @veritas/web` (or `@veritas/admin`). Output `apps/web/dist`. Env `VITE_API_URL=https://api.<domain>`.
- **api:** Fly.io / Render / Railway (WebSockets supported) using `apps/api/Dockerfile` with the repo root as build context.
- **db:** Neon or Supabase Postgres. **redis:** Upstash. **uploads:** Cloudflare R2.
- Set `WEB_ORIGIN` and `ADMIN_ORIGIN` on the API to the exact front-end URLs, and copy the CSP headers from the `Caddyfile` into your host's header config.


## TURN relay (voice calls + live camera check-ins)

Calls and camera check-ins go directly between browsers (WebRTC). Many campus and mobile networks block that,
so a relay is needed for them to connect reliably. Nothing is recorded by the relay; it only forwards encrypted media.

1. Add a DNS A record, e.g. `turn.veritas.example.com`, pointing at the server.
2. In `deploy/.env` set `TURN_DOMAIN`, `TURN_SECRET` (`openssl rand -hex 32`) and `TURN_URLS` (see `.env.example`).
3. Open the firewall: UDP+TCP **3478**, UDP **49160–49200**.
4. Start it: `docker compose --profile turn up -d` (and restart `api` so it picks up the new variables).

The API hands each signed-in user short-lived TURN credentials (`GET /api/rtc/ice`, valid for `TURN_TTL_SEC`, default 1 h),
so there are no permanent TURN passwords to leak. Without a relay, check-ins still work on most home networks, and the viewer
says clearly when a connection could not be made.
