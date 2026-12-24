# ATLAS PS-06 Live Demonstration Script (10–15 Minutes)

**Prep Before Evaluators Arrive:**
- Confirm backend (`http://127.0.0.1:8000/api/health` → `v5.5.0`) and frontend (`http://localhost:5173/`) are running.
- Keep `backend/data/bootstrap_access.local` handy privately (**never display password files on screen!**).

---

| Time | Module | Role | Action | Expected Output | Talking Point / Fallback |
|---|---|---|---|---|---|
| 0:00–1:30 | **3D City Overview** | Any | Orbit Day/Night 3D city, click camera presets | Smooth 3D city with Zones A–D, J1–J4 | Explain ATLAS vision & PS-06 privacy-first edge design |
| 1:30–3:00 | **Auth & MFA (Phase 10)** | `admin` | Open **Security** pill → sign in (demo 2-step MFA if enabled) | Frosted Security panel opens | Mention `scrypt`, RFC 6238 TOTP anti-replay, 8 RBAC roles, no hardcoded creds |
| 3:00–4:15 | **Cameras & Privacy Shield** | `admin` | Open **Cameras** & **Privacy Shield** | Shows 4 configured cameras & active fail-closed shield | *Hardware fallback:* Explain no physical RTSP camera is attached; show fail-closed privacy design & SSRF guard |
| 4:15–5:30 | **Command Center (Phase 11)** | `admin` | Open **Command Center** → check `WS LIVE`, System Health, Notifications | Real 11-service health probes + RBAC event feed | Highlight cooldown dedup & why email/SMS honestly show `NOT_CONFIGURED` |
| 5:30–6:45 | **Demo Mode (Scenarios A–F)** | `admin` | Trigger `POST /api/demo/scenario/D` & `E` via Swagger `/docs` | Shows `isDemo: true`, `PENDING_VERIFICATION`, Green Corridor route | Emphasize **zero** real DB contamination & no auto-dispatch |
| 6:45–8:15 | **Analytics (Phase 12)** | `admin` | Open **Analytics** → *Readiness & Overview* → *Forecast & Risk* | Shows exact SQLite row counts & honest `INSUFFICIENT_DATA` | Explain why we never invent traffic history or fake accuracy |
| 8:15–10:15 | **Digital Twin (Phase 13)** | `admin` | Open **Digital Twin** → run 4-Scenario *What-If* → *Route Optimizer* block `RD-J3-J4` | Recharts bar chart + detour route via `J2 → J1` | Emphasize isolated `dt_*` tables & conflict-free signals |
| 10:15–11:30 | **Security Audit & RBAC** | `operator` | Show **Security → Audit Log Chain** (`Verify Chain`) & test denied view | Valid SHA-256 chain; `operator` blocked from admin endpoints (`403`) | Mention tamper detection verified in automated tests |
| 11:30–12:30 | **Ops & Readiness (Phase 14–15)** | `admin` | Open `/docs` → `GET /api/ops/readiness` | Honest 18-subsystem statuses (`Operational`, `Degraded`, `Not Configured`, `Not Tested`) | Show `backup_restore.py` proof (`51/51` tables restored) |
| 12:30–14:00 | **Q&A & Conclusion** | — | Summarize `123/123` passing tests & honest production blockers | Clear close | Invite viva questions (see `docs/VIVA_QUESTIONS.md`) |
