# Privacy & Data Governance Document (Phase 16)

## 1. Data Lifecycle Matrix

| Data Category | Collected For | Processed Where | Storage | Access Roles | Retention |
|---|---|---|---|---|---|
| Raw CCTV Frames | Detection & anonymization | Local Edge host memory | **Not stored centrally** | None (routine) | Ephemeral (dropped after frame) |
| Anonymized Evidence Snapshots | Incident verification | Local Edge (`Privacy Shield` first) | `backend/data/evidence/` | `admin`, `operator`, `traffic_admin` | Manual archival |
| Traffic Crossings & Density | Analytics & adaptive advice | Local Edge + Backend | SQLite `vehicle_crossings`, `traffic_density_samples` | `traffic.view` | Configurable (`ATLAS_RETENTION_DAYS`, default 7d, no auto-delete) |
| User Auth & MFA Secrets | Access control | Backend | SQLite `users`, `sec_user_security` (scrypt + Fernet) | Self / `admin` / `security_admin` | While account exists |
| SHA-256 Audit Chain | Compliance & forensics | Backend | SQLite `sec_audit_chain` | `audit_logs.view` | **Indefinite** (`autoDelete: false`) |
| Simulation & Demo Data | What-If & evaluation | Backend / Memory | `dt_*` tables / `demo_state` | Authenticated (RBAC) | Configurable (`ATLAS_RETENTION_SIM_DAYS`, default 30d) |

## 2. Hard Privacy Boundaries
- **Zero Face Recognition** — no biometric templates or identity matching.
- **Zero Plate OCR** — plates are blurred/pixelated only; no registration strings extracted.
- **Fail-Closed Anonymization** — errors produce a dark privacy warning frame, never raw video.
- **Strict Separation** — raw video, real operational metadata, `dt_*` simulations, and in-memory `DEMO` scenarios never mix.
- **Secure Exports** — CSV exports neutralize formula injection (`_csv_safe`) and log every export in `sec_audit_chain`.
