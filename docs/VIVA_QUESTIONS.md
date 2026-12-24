# PS-06 Viva & Technical Q&A Preparation (45 Questions)

### Edge AI, Computer Vision & CCTV
1. **Why run AI on the Edge instead of the cloud?** — Reduces raw video bandwidth, lowers latency, prevents single-point exposure of identifiable faces/plates, and keeps local processing resilient if internet drops.
2. **Which object detector is used and why?** — `YOLOv8n` exported to ONNX (`12.24 MB`), selected for lightweight real-time CPU inference via `onnxruntime` without requiring PyTorch at runtime.
3. **Why ONNX Runtime instead of PyTorch?** — Smaller footprint, deterministic cross-platform deployment, fast CPU inference (`CPUExecutionProvider`), and zero heavy CUDA dependency for dev laptops.
4. **How does vehicle tracking avoid double-counting?** — `ByteTrackLite` assigns persistent anonymous track IDs; counting triggers once per track crossing a virtual line in a recorded direction.
5. **What vehicle classes are supported?** — `car`, `motorcycle`, `bus`, `truck`, and `bicycle` (strictly matching supported YOLO COCO classes).
6. **How do you prevent RTSP hangs when a camera is unreachable?** — A TCP preflight (`<= 3.5s`) checks reachability before handing the stream to OpenCV capture.
7. **How are duplicate camera streams avoided?** — `capture_manager` maintains one `CaptureWorker` thread per camera ID and shares frames downstream.
8. **Why does the system use `np.frombuffer` to load YuNet ONNX?** — On Windows, OpenCV C++ file loaders can fail on Unicode paths containing en-dashes (`–`); loading bytes into `np.frombuffer` avoids that bug.
9. **What happens if a webcam disconnects mid-stream?** — Worker marks status `OFFLINE`/`ERROR`, records `last_error`, releases hardware cleanly, and triggers Command Center camera alerts.
10. **Are camera passwords ever sent to the frontend?** — No. Stream URLs are encrypted at rest with Fernet (`ATLAS_SECRET_KEY`), masked in responses, and stripped from event payloads.

### Privacy Shield & Ethics
11. **What does "fail-closed" Privacy Shield mean?** — If face or plate detection fails or throws an error, the system replaces the frame with a dark warning frame instead of exposing the raw unmasked video.
12. **Which model detects human faces?** — OpenCV `YuNet` (`face_detection_yunet_2023mar.onnx`, MIT license, `227.1 KB`), running locally on CPU.
13. **Do you perform face recognition or identity matching?** — **No.** No face embeddings, identities, or recognition databases exist anywhere in the codebase.
14. **Do you perform license-plate OCR?** — **No.** Number plates are blurred/pixelated only; no registration strings are extracted or stored.
15. **How does the event bus protect privacy?** — `CommandEventEngine.publish_event` strips binary/sensitive keys (`frame`, `rawFrame`, `imageBytes`, `jpeg`, `video`, `rtspUrl`, `password`).

### Traffic Management, Emergencies & Incidents
16. **How do you guarantee traffic signals never show conflicting greens?** — The state machine enforces `NS_GREEN → NS_YELLOW → ALL_RED_1 → EW_GREEN → EW_YELLOW → ALL_RED_2`; both axes can never be green simultaneously.
17. **Does ATLAS control real public traffic lights?** — **No.** All signal logic runs strictly in `SIMULATION_MODE` with no PLC/controller hardware output.
18. **How is starvation of low-volume lanes prevented?** — Bounded `min_green` / `max_green` limits and fairness constraints cap continuous green duration on one axis.
19. **Does AI automatically dispatch an ambulance?** — **No.** Visual detections are marked `PENDING_VERIFICATION` and require authorized operator verification.
20. **Which algorithm calculates emergency Green Corridor routes?** — Dijkstra shortest/congestion-aware pathfinding over the `ROAD_NODES`/`ROAD_EDGES` graph.
21. **Are accident detections claimed to be deep-learning trained?** — **No.** Phase 7 transparently labels detections as **heuristic** (motion/stationary-vehicle rules) requiring human review.
22. **How are false positives handled in analytics?** — `FALSE_POSITIVE` and `REJECTED` incidents are strictly excluded from verified accident counts.

### Federated Learning & Predictive Maintenance
23. **What is Federated Learning in ATLAS?** — Edge clients train local model updates without uploading raw CCTV footage; the central coordinator aggregates accepted weight updates via **Authenticated FedAvg**.
24. **What privacy safeguards are in the FL pipeline?** — L2 update clipping + Gaussian differential privacy noise + AES-256-GCM update encryption + client authorization checks.
25. **Why not call it cryptographic "Secure Aggregation"?** — Because it implements authenticated FedAvg + DP/clipping rather than multi-party secret-sharing secure aggregation (honestly labeled).
26. **How are predictive maintenance metrics collected?** — Real host CPU, RAM, disk, and uptime via `psutil`. Unsupported metrics (CPU temp on Windows, GPU) honestly display `None`/`N/A`.
27. **Do you predict exact hardware failure dates?** — **No.** Without labeled failure datasets, risk levels use transparent heuristic thresholds.

### Cybersecurity, RBAC & Audit
28. **Which password hashing algorithm is used?** — Salted `hashlib.scrypt` (memory-hard KDF, zero plain-text storage).
29. **How does MFA work in this project?** — Pure-stdlib RFC 6238 TOTP (`otpauth://` URI + Fernet-encrypted secret + `last_used_step` anti-replay + 8 SHA-256-hashed single-use recovery codes).
30. **Why add persistent DB session revocation?** — In-memory revocation lists are lost on restart; `sec_sessions` in SQLite keeps logout/revocation effective across restarts.
31. **What is SSRF and how do you block it on camera URLs?** — Server-Side Request Forgery tricks the backend into probing internal URLs. `ssrf.py` blocks `169.254.169.254`, multicast, loopback (default), and disallowed schemes like `file://`.
32. **How does the tamper-evident audit chain work?** — Each `sec_audit_chain` row stores SHA-256(`prev_hash` + row payload). Editing any past row breaks the hash chain, detected by `/api/security/audit/verify`.
33. **Is the audit chain equivalent to hardware WORM?** — **No.** It is a tamper-evident software hash chain inside SQLite, not immutable cloud/hardware WORM storage.
34. **What vulnerability did your own security testing catch?** — An IDOR bug in `POST /api/security/sessions/{jti}/revoke` allowing cross-user session revocation; fixed with ownership/permission checks.
35. **What is CSV formula injection and how is it fixed?** — Malicious cells starting with `=`, `+`, `-`, `@` execute formulas in Excel. `_csv_safe()` prefixes those cells with `'`.

### Command Center, Analytics, Digital Twin & DevOps
36. **How does real-time WebSocket authorization work?** — `/api/command/ws` validates the session token (`4401` on failure), filters broadcasts and replay events strictly by RBAC permissions, and sends `25s` heartbeats.
37. **Why does notification deduplication matter?** — Without cooldown keys, persistent faults (like an offline camera) would spam hundreds of duplicate alerts per minute.
38. **Why does Phase 12 show `INSUFFICIENT_DATA` on a fresh database?** — Forecasting requires ≥ `6` chronological `traffic_density_samples`; the system refuses to fabricate synthetic history.
39. **How is forecasting validated without data leakage?** — Strict chronological walk-forward split (`75%` train / `25%` test) reporting `MAE`, `RMSE`, `MAPE`, and naive-baseline comparison.
40. **Why does AI Insights state "Correlation does not prove causation"?** — High Pearson `r` only shows co-movement between two variables, not causal proof.
41. **How does the Digital Twin prevent contaminating live analytics?** — All twin nodes, roads, scenarios, sessions, and results reside in isolated `dt_*` tables; zero rows write to `vehicle_crossings` or `phase7_incidents`.
42. **Why is our traffic simulation not called SUMO/VISSIM?** — It is a lightweight discrete-time queue & conflict-free signal model suited for interactive What-If comparison, not calibrated car-following physics.
43. **Why not deploy the whole app to Firebase Cloud Functions?** — Serverless functions cannot reliably run continuous RTSP/OpenCV streams, ONNX detection loops, or long-lived WebSockets.
44. **How do you safely back up a WAL-mode SQLite DB while running?** — Using Python's online `sqlite3.Connection.backup()` API plus `PRAGMA integrity_check` and SHA-256 manifest verification (`backend/scripts/backup_restore.py`).
45. **What are the top production blockers before public launch?** — TLS/WSS termination, migrating legacy `AUD-01` (`X-Atlas-Role`) routes, running Docker builds on a Docker-enabled host, field RTSP/GPU testing, and PostgreSQL + Redis for multi-worker scaling.
