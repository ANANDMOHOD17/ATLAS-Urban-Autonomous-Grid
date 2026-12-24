# PS-06 Final Academic Project Report
## Privacy-Preserving Edge AI for Industrial & Civic Automation (ATLAS)

### Chapter 1 – Introduction
Modern smart cities rely on CCTV networks for traffic monitoring and civic safety. However, streaming unmasked video to centralized clouds introduces severe privacy risks, high bandwidth cost, and latency. **ATLAS** addresses PS-06 by running privacy anonymization and vehicle analytics locally on edge nodes while coordinating smart-city operations through a secured command center and digital twin.

### Chapter 2 – Existing System & Limitations
Conventional CCTV setups stream raw video to central servers with manual monitoring, static fixed-time traffic lights, no automated face/plate anonymization, and fragmented operator tools. They suffer from privacy exposure, delayed incident detection, and poor adaptability to congestion or emergencies.

### Chapter 3 – Proposed System
ATLAS implements an edge-first modular monolith combining: local `OpenCV` + `YOLOv8n` + `ByteTrackLite` detection/tracking, fail-closed Privacy Shield (YuNet face + plate anonymization), safe adaptive signal recommendations (`SIMULATION_MODE`), manual-verified emergency Green Corridor routing, heuristic incident detection, Authenticated FedAvg Federated Learning with DP, real `psutil` predictive maintenance, multi-layer cybersecurity (TOTP MFA, 8-role RBAC, SSRF guard, SHA-256 audit chain), WebSocket Command Center, SQL/Recharts Analytics, and an isolated Smart City Digital Twin.

### Chapter 4 – System Requirements
- **Hardware (dev/tested):** 64-bit PC, 4+ CPU cores, 6+ GB RAM (tested on 12-core, 5.35 GB RAM, CPU-only). Optional: USB webcam, authorized IP/RTSP camera, CUDA GPU.
- **Software:** Node.js `20+`, Python `3.12+`, FastAPI, React 18, Vite, OpenCV, ONNX Runtime, SQLite (WAL), optional Docker Compose.
- **Functional:** Camera CRUD, anonymization, detection/counting, signal recommendations, incident/emergency workflows, FL rounds, RBAC security, alerts, analytics, simulation, backup/restore.
- **Non-Functional:** Privacy-by-design (fail-closed), zero raw video on event bus, low-latency REST (`3–111 ms` locally), auditability (SHA-256 chain), safe isolation of simulated data.

### Chapter 5 – System Architecture
See [SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md) for the Mermaid architecture diagram, 51-table SQLite WAL design, API router catalog, and data isolation boundaries.

### Chapter 6 – Implementation
Implemented incrementally across Phases 1–15: React 18 / Three.js 3D Digital Twin + frosted-glass floating command UI; FastAPI backend (`v5.5.0`) with modular routers (`cameras`, `ai`, `privacy`, `traffic`, `emergency`, `incidents`, `federated`, `maintenance`, `security`, `command`, `analytics`, `twin`, `ops`, `demo`). All simulated data (`dt_*` tables & in-memory `demo_state`) stays strictly isolated from operational records.

### Chapter 7 – Security and Privacy
Multi-layered defense: salted `scrypt` password hashing, RFC 6238 TOTP MFA with anti-replay & single-use recovery codes, 8-role server-enforced RBAC, persistent DB session revocation, account lockout (`423`), SSRF URL guard, sliding-window rate limits (`429`), `2 MB` body cap (`413`), security headers, CSV formula-injection neutralization, and SHA-256 hash-chained audit logging. Privacy Shield applies fail-closed anonymization with zero face recognition and zero plate OCR.

### Chapter 8 – Testing and Results
All **123 / 123** automated checks passed across Phases 10–15 (`40+25+22+18+10+8`), TypeScript builds cleanly (`2938` modules, `0` errors), online SQLite backup/verify/restore matched `51/51` tables, and measured local endpoint latencies ranged from `3.41 ms` (`/api/health`) to `110.93 ms` (`/api/command/overview`). Full breakdown in [TESTING_AND_SECURITY_REPORT.md](TESTING_AND_SECURITY_REPORT.md).

### Chapter 9 – Deployment
Hybrid deployment recommended: static SPA (`dist/`) on Vercel / Firebase Hosting / Nginx + FastAPI container on an always-on Docker host behind Cloudflare/Nginx HTTPS + local Edge hardware for continuous CCTV processing. See [../DEPLOYMENT.md](../DEPLOYMENT.md), `Dockerfile`, `backend/Dockerfile`, `docker-compose.yml`, and `.github/workflows/ci-cd.yml`.

### Chapter 10 – Conclusion & Future Scope
ATLAS demonstrates a complete, honest, privacy-preserving smart-city automation platform grounded in real backend APIs, strict RBAC/security hardening, and verifiable isolation between real and simulated data. Key future work: field deployment with physical RTSP cameras & GPUs, PostgreSQL + Redis horizontal scaling, custom-trained emergency-vehicle detectors, closing legacy `AUD-01`, and TLS/mTLS termination.
