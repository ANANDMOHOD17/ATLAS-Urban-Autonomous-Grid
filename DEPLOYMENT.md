# ATLAS – Production Deployment & Operations Guide (Phase 14)

**Project:** Privacy-Preserving Edge AI for Industrial & Civic Automation (`v5.4.0`)

## 1. Architecture Overview (Modular Monolith + Edge-First Privacy)

```
[Local Edge Hardware: CCTV + OpenCV + Privacy Shield + YOLO]
            │  (Anonymized metadata & masked snapshots only — NO raw video upload)
            ▼
[Nginx Reverse Proxy / Cloudflare HTTPS + TLS]
   ├── /            → React 18 + Vite Static SPA (dist/)
   ├── /api/*       → FastAPI Modular Monolith (Uvicorn single worker, port 8000)
   └── /api/command/ws → Authenticated RBAC-filtered WebSocket
            │
            ▼
[Persistent Volume: SQLite WAL (atlas.db) — Migrated to PostgreSQL at multi-worker scale]
```

> **Important Single-Worker Constraint:** Because in-process `capture_manager`, `signal_manager`, `corridor_manager`, `maintenance_monitor`, and WebSocket subscribers run in memory, run Uvicorn with **1 worker** until a shared broker (Redis) + managed PostgreSQL are introduced.

## 2. Firebase Compatibility Review

| Option | Fit | Notes |
|---|---|---|
| **Firebase-only** | **Not Recommended** | Cloud Functions cannot run continuous RTSP/OpenCV streams, YOLOv8/YuNet ONNX loops, or persistent WebSockets reliably. |
| **Hybrid Firebase + Backend** | **Acceptable (UI only)** | `firebase.json` is already configured strictly for static hosting of `dist/` (ignoring `backend/**`). Backend remains on Docker/VPS/Cloud Run. |
| **Full Hybrid (Recommended)** | **Best Fit** | Static SPA on Vercel / Firebase Hosting / Nginx + Backend container on a persistent VM / Docker host / always-on container + local Edge hardware for continuous CCTV processing. |

## 3. Prerequisites & Runtime Versions

- **Node.js:** `20.x` (local verified: `v26.12.1`)
- **Python:** `3.12+` (local verified: `3.14.10`)
- **Docker & Compose:** Docker Engine `24+` (not installed on current local Windows host)

## 4. Environment Variables

Copy `backend/.env.example` → `backend/.env` and `.env.example` → `.env`. **Never commit `.env` or keys.**

Required in production:
- `ATLAS_ENV=production`
- `ATLAS_CORS_ORIGINS=https://your-domain.example`
- `ATLAS_SECRET_KEY=<Fernet key>` (encrypts stored RTSP/IP URLs & MFA secrets)
- `ATLAS_TOKEN_SECRET=<64-hex random string>` (signs session & stream tokens)
- `ATLAS_ADMIN_PASSWORD`, `ATLAS_OPERATOR_PASSWORD`, `ATLAS_AUDITOR_PASSWORD` (first-run bootstrap only)
- `ATLAS_ALLOW_LOOPBACK_CAMERAS=0` (SSRF protection)
- Optional: `ATLAS_TRUSTED_CAMERA_CIDRS`, `ATLAS_SMTP_*`, `ATLAS_SMS_*`, `ATLAS_PUSH_VAPID_KEY`

**Secret Rotation:** Rotate `ATLAS_TOKEN_SECRET` (invalidates existing sessions cleanly), update `ATLAS_ADMIN_PASSWORD` via `/api/security/users/change-password`, and re-encrypt camera credentials before rotating `ATLAS_SECRET_KEY`.

## 5. Local Development Commands

```powershell
# Backend
python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000

# Frontend
npm run dev -- --port 5173 --host

# Production frontend build
npx tsc --noEmit
npm run build
```

## 6. Docker Compose Startup (Requires Docker Host)

```bash
cp backend/.env.example backend/.env
# Edit backend/.env with strong production secrets
docker compose up --build -d
docker compose ps
curl -fsS http://localhost/api/health
```

## 7. Online SQLite Backup, Verification & Restore

```powershell
# Create verified online backup + SHA-256 manifest
python backend/scripts/backup_restore.py backup --dest backups

# Verify integrity & hash
python backend/scripts/backup_restore.py verify --file backups/atlas_backup_<TIMESTAMP>.db

# Restore into a separate test path (never overwrite live DB blindly)
python backend/scripts/backup_restore.py restore --file backups/atlas_backup_<TIMESTAMP>.db --target backups/restore_test.db
```

**Recommended policy:** Daily automated backup, retain 14–30 days offsite encrypted. Never auto-delete `sec_audit_chain`.

## 8. Rollback Procedure

1. Stop container: `docker compose down`.
2. Restore previous known-good image tag and/or restore verified SQLite backup into the persistent volume.
3. Restart: `docker compose up -d` and verify `GET /api/health`.

## 9. Known Production Blockers Before Public Launch

1. **TLS/HTTPS Termination:** Terminate HTTPS/WSS at Cloudflare, Caddy, or Nginx with valid certificates.
2. **Legacy `X-Atlas-Role` Routes (`AUD-01`):** Migrate Step 4–7 `/api/smart-grid` and `/api/federated` routes to Bearer session auth.
3. **Physical Edge Hardware:** Validate actual USB webcam / authorized RTSP CCTV / GPU node connectivity before citing field throughput.
4. **Multi-Worker Scale:** Replace SQLite + in-memory WS/rate-limiter with PostgreSQL + Redis if horizontal scaling is required.
