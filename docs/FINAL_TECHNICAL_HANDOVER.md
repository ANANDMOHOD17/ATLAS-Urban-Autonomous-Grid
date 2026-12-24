# Final Technical Handover — ATLAS (`v5.6.0`, Phases 1–16)

**Project:** *Privacy-Preserving Edge AI for Industrial & Civic Automation (PS-06)*

## 1. Summary of Changes (Phase 16)
- **Role-isolated overview caching** (`backend/app/api/command.py`): 3s TTL keyed by `(role, sorted_permissions)` with immediate invalidation on ingest/acknowledge (`110.93 ms → 13.71 ms`).
- **Real HTTP telemetry middleware & API** (`backend/app/security/middleware.py`, `backend/app/api/ops.py`, `backend/app/main.py`): adds `X-Response-Time-Ms` header and RBAC-protected `GET /api/ops/telemetry`.
- **Frontend lazy code-splitting** (`src/components/atlas/AtlasLayout.tsx`): splits `CommandCenterPanel`, `AnalyticsPanel`, `DigitalTwinPanel`, and Recharts into lazy chunks (`index-*.js`: `1,052.02 kB → 498.11 kB`, `-57.1%` gzip).
- **Docker hygiene** (`docker-compose.yml`): added `json-file` log rotation (`10m × 3`) and container CPU/memory limits.
- **Complete Handover Documentation** (`docs/`): 14 technical, academic, presentation, demo, viva, and governance documents.

## 2. Modified Files (Phase 16)
- `backend/app/security/middleware.py`
- `backend/app/api/command.py`
- `backend/app/api/ops.py`
- `backend/app/main.py`
- `src/components/atlas/AtlasLayout.tsx`
- `docker-compose.yml`
- `docs/ADVANCED_OPTIMIZATION_REPORT.md`, `docs/PERFORMANCE_COMPARISON.md`, `docs/SYSTEM_OBSERVABILITY.md`, `docs/DATA_GOVERNANCE.md`, `docs/REGRESSION_TEST_REPORT.md`, `docs/FUTURE_ARCHITECTURE.md`, `docs/FINAL_TECHNICAL_HANDOVER.md`

## 3. Verification Status
- **134 / 134** automated checks passed across Phases 10–16 (`0` failures).
- `npx tsc --noEmit && npm run build` passed (`2938` modules, `0` errors).
- Online SQLite WAL backup, SHA-256 verification, and exact `51/51` table restore verified.
- Privacy Shield fail-closed active; zero face recognition, zero plate OCR, zero raw CCTV frames on event bus; zero simulation contamination of operational tables.

## 4. Remaining Limitations & Deployment Blockers
1. No physical CCTV cameras or GPU attached in the dev host.
2. Docker is not installed locally (Dockerfiles/Compose/CI ready, unbuilt here).
3. Legacy Step 4–7 `X-Atlas-Role` routes (`AUD-01`) need migration to Bearer session auth before public production.
4. Terminate TLS/HTTPS & WSS behind Cloudflare / Caddy / Nginx in production.
5. `vehicle_crossings` and `traffic_density_samples` are empty until continuous Edge AI camera processing runs.

## 5. Exact Run Commands
```powershell
# Backend (port 8000)
python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000

# Frontend (port 5173)
npm run dev -- --port 5173 --host

# Safe online backup
python backend/scripts/backup_restore.py backup --dest backups
```
*Full deployment, rollback, and Firebase comparison guide in [../DEPLOYMENT.md](../DEPLOYMENT.md).*
