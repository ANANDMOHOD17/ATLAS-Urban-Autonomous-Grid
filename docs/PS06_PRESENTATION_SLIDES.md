# PS-06 Final Presentation Slide Deck (18 Slides)
*Note: `python-pptx` is not installed in this Python 3.14 environment; this document provides complete slide-by-slide content ready for PowerPoint/Google Slides import without fabricated screenshots or metrics.*

---

## Slide 1 — Title Slide
- **Title:** ATLAS – Urban Autonomous Grid
- **Subtitle:** Privacy-Preserving Edge AI for Industrial & Civic Automation (PS-06)
- **Version:** `v5.5.0` (Phases 1–15)
- *Speaker note:* Introduce the vision: privacy-first edge intelligence for smart-city traffic, safety, and digital-twin coordination.

## Slide 2 — Introduction
- Growing urban traffic congestion, safety incidents, and CCTV deployment.
- Need to automate detection and traffic intelligence **without** compromising citizen privacy.

## Slide 3 — Problem Statement (PS-06)
- Raw CCTV streaming exposes citizen faces & vehicle plates.
- Centralized cloud video pipelines incur high bandwidth, latency, and breach risk.
- Static signal timers fail to adapt to real-time demand or emergencies.

## Slide 4 — Existing System & Limitations
- Manual monitoring across disconnected dashboards.
- Fixed-time traffic lights with no feedback loop.
- No fail-closed anonymization or tamper-evident audit logging.

## Slide 5 — Proposed Solution
- **Edge-First Modular Monolith:** Run anonymization + vehicle detection locally.
- Send only anonymized counts, metadata, health, and authorized alerts centrally.
- Coordinate via RBAC-secured Command Center, Analytics & Digital Twin.

## Slide 6 — Project Objectives
1. Real-time CCTV ingestion & vehicle counting (`YOLOv8n` + `ByteTrackLite`).
2. Fail-closed face & license-plate anonymization (**no recognition, no OCR**).
3. Safe adaptive traffic recommendations & emergency Green Corridor planning.
4. Authenticated Federated Learning, `psutil` predictive maintenance, TOTP MFA & SHA-256 audit chain.
5. Isolated Smart City Digital Twin & What-If simulation.

## Slide 7 — Technology Stack
- **Frontend:** React 18, TypeScript, Vite, Three.js / R3F, Recharts, Zustand, Tailwind CSS.
- **Backend:** Python 3.14, FastAPI, Uvicorn, Pydantic, WebSockets, Cryptography, `psutil`.
- **AI/CV:** OpenCV Headless `5.0`, ONNX Runtime `1.30` (CPU), YOLOv8n, YuNet.
- **DB & DevOps:** SQLite (WAL, `51` tables), Docker, Nginx, GitHub Actions CI/CD.

## Slide 8 — Overall System Architecture
- Edge Pipeline → FastAPI Modular Monolith (`14` routers) → SQLite WAL + Authenticated WS → React/3D UI.
- Isolated `dt_*` simulation tables + in-memory evaluator Demo Mode (`A–G`).

## Slide 9 — CCTV & Edge AI Workflow
- `Camera Source → TCP Preflight (≤3.5s) → OpenCV → Privacy Shield → YOLOv8n → ByteTrackLite → Virtual Line Counting → Metadata DB`.
- Duplicate stream prevention and graceful disconnection handling.

## Slide 10 — Privacy Shield (Core PS-06 Differentiator)
- Face blur (`YuNet` ONNX, MIT) + number-plate blur (`license_plate_yolov8.onnx`).
- **Fail-closed:** model failure replaces frame with dark privacy warning — never exposes raw video.
- Zero face recognition, zero identity matching, zero plate OCR.

## Slide 11 — Intelligent Traffic Management
- Conflict-free phase machine: `NS_GREEN → NS_YELLOW → ALL_RED → EW_GREEN → EW_YELLOW → ALL_RED`.
- Min/max green bounds & pedestrian safety clearance (`SIMULATION_MODE` — no live public controller override).

## Slide 12 — Emergency Vehicle & Green Corridor
- Manual authorized verification workflow (`DETECTED → PENDING_VERIFICATION → VERIFIED → ACTIVE → COMPLETED`).
- Dijkstra shortest/congestion-aware corridor planning across `J1–J4`, `HOSP`, `FIRE_STN`, `POLICE_HQ`.

## Slide 13 — Federated Learning & Predictive Maintenance
- **FL:** Authenticated `FedAvg` + L2 gradient clipping + Gaussian DP (zero raw video uploaded).
- **Maintenance:** Real `psutil` CPU/RAM/disk/uptime monitoring (CPU temp/GPU honestly marked `N/A`).

## Slide 14 — Centralized Command Center & Cybersecurity
- Unified event bus with cooldown dedup, escalation policies, persistent notifications, and RBAC-filtered WebSocket.
- **Security:** `scrypt`, RFC 6238 TOTP MFA (anti-replay + recovery codes), 8 roles, SSRF guard, `429` rate limit, SHA-256 hash-chained audit log.

## Slide 15 — Advanced Analytics & Forecasting
- Real SQL `GROUP BY` history, dynamic peak-hour discovery, Pearson correlation insights (*"correlation ≠ causation"*).
- Chronological walk-forward `SMA` / `EXP_SMOOTHING` vs. `NAIVE` baseline (`MAE`/`RMSE`/`MAPE`).
- Honestly reports `INSUFFICIENT_DATA` when live DB has `< 6` samples.

## Slide 16 — Smart City Digital Twin & What-If Simulation
- Logical 8-node / 8-road graph linked to Phase 2 cameras without duplicating records.
- Playback controls (`Start/Pause/Resume/Step/Reset/Stop`), closure rerouting, and multi-scenario What-If comparison.
- Verified **zero contamination** of real operational DB tables.

## Slide 17 — Real Testing Results & Measured Performance
- **123 / 123** automated checks passed (Phases 10–15).
- Frontend production build: `2938` modules, `0` TS errors.
- Online SQLite backup/verify/restore: `51/51` tables exact parity.
- Local API latencies (`n=10`): `/api/health` `3.41 ms`, `/api/cameras` `19.19 ms`, `/api/twin/overview` `40.61 ms`, `/api/command/overview` `110.93 ms`, `180s` Digital Twin sim `10.80 ms`.

## Slide 18 — Limitations, Future Scope & Conclusion
- **Honest Limitations:** No physical CCTV/GPU attached; Docker not installed locally; legacy `AUD-01` routes & TLS pending before public prod.
- **Future Scope:** Multi-camera field pilot, PostgreSQL + Redis horizontal scaling, custom emergency YOLO model, SUMO/LSTM forecasting.
- **Conclusion:** Working, verifiable, privacy-preserving smart-city platform ready for PS-06 evaluation.
