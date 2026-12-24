# Future-Ready Architecture & Scalability Guide (Phase 16)

## 1. Current Architecture (Right-Sized Modular Monolith)
- Single FastAPI process (`v5.6.0`) with cleanly separated routers (`cameras`, `ai`, `privacy`, `traffic`, `emergency`, `incidents`, `federated`, `maintenance`, `security`, `command`, `analytics`, `twin`, `ops`, `demo`).
- Single-writer SQLite WAL (`51` tables) + in-process WS hub & rate-limiter.

## 2. Safe Expansion Paths (When Real Demand Requires It)

| Growth Dimension | Trigger Threshold | Clean Upgrade Path |
|---|---|---|
| **Multi-worker / HA API** | > 200 concurrent dashboard users or multi-AZ SLA | Replace SQLite → PostgreSQL (Supabase/RDS); replace in-memory WS/cache/rate-limiter → Redis Pub/Sub |
| **Many CCTV Cameras** | > 4–8 simultaneous HD streams per host | Deploy dedicated Edge Jetson/GPU boxes running local OpenCV + Privacy Shield + YOLO; push only anonymized metadata to central API |
| **Advanced Forecasting** | ≥ 30–90 days of real `traffic_density_samples` | Add ARIMA/Prophet/LSTM alongside existing `SMA`/`EXP_SMOOTHING` using the existing `an_forecast_models` registry & walk-forward harness |
| **Calibrated Traffic Sim** | Need physical car-following accuracy | Export `dt_nodes`/`dt_roads` to SUMO via TraCI while preserving isolated `dt_*` storage |
| **Additional Operators/Roles** | New municipal departments | Add roles directly in `sec_roles` via `PUT /api/security/roles/{name}` (zero code changes needed) |

## 3. Non-Negotiable Safety Invariants for Future Work
- Never connect simulations directly to live public traffic controllers without separate hardware safety certification.
- Keep `Privacy Shield` fail-closed before any cloud transmission.
- Keep `sec_audit_chain` immutable/append-only (upgrade to external WORM storage in regulated production).
