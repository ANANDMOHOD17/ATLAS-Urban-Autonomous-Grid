# System Observability Guide (Phase 16)

## 1. Live Observability Endpoints
| Endpoint | Auth / RBAC | Data Returned |
|---|---|---|
| `GET /api/health` | Public | Service status, version (`5.6.0`), all `14` phase module flags, Privacy Shield state |
| `GET /api/ops/readiness` | Authenticated | Honest 18-subsystem status (`Operational`, `Degraded`, `Offline`, `Not Configured`, `Not Tested`) |
| `GET /api/ops/metrics` | `security_events.view` | Uptime, SQLite WAL size, `51` table row counts, WS client count |
| `GET /api/ops/telemetry` | `security_events.view` | Live request count, 5xx error rate, avg/p95 latency, status distribution, slowest endpoints |
| `GET /api/command/health` | Authenticated | `11` real backend dependency probes with response ms |
| `GET /api/maintenance/overview` | `maintenance.view` | Real `psutil` CPU/RAM/disk/uptime metrics (unsupported CPU temp/GPU marked `N/A`) |

## 2. Correlation & Headers
Every HTTP response includes:
- `X-Request-ID`: validated (`^[A-Za-z0-9._-]{1,64}$`) or freshly generated correlation ID logged in `sec_audit_chain`.
- `X-Response-Time-Ms`: exact server-side processing latency.

## 3. Logging Safety Guarantees
- **Never logged:** passwords, session/refresh tokens, RTSP credentials, raw CCTV frames, face images, or license plates.
- Unavailable metrics return `null` / `Not Available` / `Not Configured` — never misleading zeros.
