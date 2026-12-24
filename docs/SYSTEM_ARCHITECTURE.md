# System Architecture, Stack, Database & API Documentation

## 1. High-Level Architecture

```mermaid
flowchart LR
    CAM["CCTV / Webcam / RTSP"] --> EDGE["Edge Pipeline (OpenCV + Privacy Shield + YOLOv8n + ByteTrackLite)"]
    EDGE -->|"Anonymized Metadata Only (No Raw Video)"| API["FastAPI Modular Monolith (v5.5.0)"]
    API --> DB[("SQLite WAL (51 Tables)")]
    API --> WS["Authenticated RBAC WebSocket (/api/command/ws)"]
    API --> TWIN["Isolated Digital Twin Engine (dt_* Tables)"]
    API --> DEMO["In-Memory Demo Mode (A–G)"]
    WS --> UI["React 18 + TypeScript + Vite + Three.js + Recharts"]
    API --> UI
```

## 2. Actual Technology Stack
- **Frontend:** React `18.3.1`, TypeScript `5.6.3`, Vite `5.4.11`, Three.js `0.169.0`, `@react-three/fiber 8.17.10`, Recharts `3.11.3`, Zustand `5.0.1`, Tailwind CSS `3.4.15`.
- **Backend:** Python `3.14.10`, FastAPI `0.142.2`, Uvicorn `0.54.0`, Pydantic `2.13.5`, WebSockets `17.2`, Cryptography `50.0.2`, `psutil 7.2.2`.
- **Computer Vision / ML:** `opencv-python-headless 5.0.0.93`, `onnxruntime 1.30.0` (CPUExecutionProvider), `yolov8n.onnx` (vehicle detection), `face_detection_yunet_2023mar.onnx` (face blur), `license_plate_yolov8.onnx` (plate blur).
- **Database:** SQLite in WAL mode (`backend/data/atlas.db`, `51` tables across Phases 2–14).

## 3. Privacy & Security Guarantees
1. **Fail-Closed Privacy Shield:** If face or plate detection fails, frames are replaced with a dark privacy warning instead of exposing raw identifiable frames.
2. **Zero Face Recognition / Zero Plate OCR:** Only Gaussian/pixelation anonymization is applied; no biometric embeddings or registration strings are stored.
3. **Edge-First Data Minimization:** Raw CCTV frames are stripped from generic events (`rawFrame`, `imageBytes`, `jpeg`, `video`, `rtspUrl`, `password`).
4. **Defense-in-Depth:** Salted `scrypt` password hashing, RFC 6238 TOTP MFA with anti-replay, 8-role granular RBAC, persistent DB session revocation, SSRF guard on IP/RTSP URLs, sliding-window rate limits (`429`), `2 MB` body cap (`413`), and SHA-256 hash-chained `sec_audit_chain`.

## 4. Major API Router Catalog (`http://127.0.0.1:8000/openapi.json`)
| Prefix | Phase | Purpose |
|---|---|---|
| `/api/auth/*` | 2, 10 | Login (MFA-aware), logout, session info |
| `/api/cameras/*` | 2 | CRUD, probe webcams, stream info, health |
| `/api/ai/*` | 3 | Edge AI detection workers, counting, analytics |
| `/api/privacy/*` | 4 | Privacy Shield status, config, audit |
| `/api/traffic-mgmt/*` | 5 | Intersections, adaptive signals (`SIMULATION_MODE`) |
| `/api/emergency/*` | 6 | Emergency verification & Green Corridor planner |
| `/api/incidents-p7/*` | 7 | Heuristic accidents & traffic anomalies |
| `/api/fl/*` | 8 | FL clients, Authenticated FedAvg, model registry |
| `/api/maintenance/*` | 9 | Real `psutil` metrics, risk rules, alerts |
| `/api/security/*` | 10 | Overview, report, users, roles, MFA, sessions, SHA-256 audit |
| `/api/command/*` & `/api/command/ws` | 11 | Unified event bus, notifications, escalations, map, reports, WS |
| `/api/analytics/*` | 12 | Readiness, SQL traffic history, peaks, SMA/SES forecasts, insights |
| `/api/twin/*` | 13 | Road/node CRUD, playback sim, What-If compare, Dijkstra routing |
| `/api/ops/*` | 14–15 | Live ops metrics, 18-subsystem readiness, safe retention |
| `/api/demo/*` | 15 | Isolated evaluator Demo Mode (Scenarios A–G) |

## 5. Data Isolation Model
- **Real Operational Tables:** `cameras`, `vehicle_crossings`, `traffic_density_samples`, `phase7_incidents`, `emergency_requests`, `sec_audit_chain`.
- **Isolated Simulation Tables:** `dt_nodes`, `dt_roads`, `dt_scenarios`, `dt_sim_sessions`, `dt_sim_results`.
- **Isolated Evaluator Demo Buffer:** In-memory `demo_state` (never persists fake records to operational tables).
