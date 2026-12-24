from __future__ import annotations

import re
import secrets
import threading
import time
from collections import deque
from typing import Deque, Dict, List, Tuple

from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

MAX_BODY_BYTES = 2 * 1024 * 1024  # 2 MB safe JSON API ceiling
_SAFE_REQ_ID_RE = re.compile(r"^[A-Za-z0-9._-]{1,64}$")


class SecurityHardeningMiddleware(BaseHTTPMiddleware):
    """
    Phase 10 HTTP Security Layer:
    - Assigns unique X-Request-ID for audit correlation
    - Injects standard security headers (nosniff, DENY, no-referrer, Permissions-Policy)
    - Enforces request body size limit (413)
    - Lightweight sliding-window per-IP rate limiting (stricter on /api/auth/login)
    """

    def __init__(self, app, rate_limit_per_min: int = 240, login_limit_per_min: int = 20) -> None:
        super().__init__(app)
        self.rate_limit_per_min = rate_limit_per_min
        self.login_limit_per_min = login_limit_per_min
        self._buckets: Dict[Tuple[str, str], Deque[float]] = {}
        self._lock = threading.Lock()
        # Phase 16 lightweight in-process observability (zero PII, zero tokens)
        self._stats_lock = threading.Lock()
        self._req_count = 0
        self._err_count = 0
        self._status_counts: Dict[int, int] = {}
        self._recent_latency_ms: Deque[float] = deque(maxlen=500)
        self._path_stats: Dict[str, List[float]] = {}

    def get_telemetry(self) -> Dict[str, object]:
        with self._stats_lock:
            lats = list(self._recent_latency_ms)
            avg_ms = round(sum(lats) / len(lats), 2) if lats else None
            p95_ms = round(sorted(lats)[int(len(lats) * 0.95) - 1], 2) if len(lats) >= 20 else avg_ms
            slowest = sorted(
                (
                    {"path": p, "count": int(v[0]), "avgMs": round(v[1] / max(1.0, v[0]), 2), "maxMs": round(v[2], 2)}
                    for p, v in self._path_stats.items()
                ),
                key=lambda x: x["avgMs"],
                reverse=True,
            )[:10]
            return {
                "totalRequests": self._req_count,
                "errorResponses5xx": self._err_count,
                "errorRatePct": round((self._err_count / self._req_count) * 100.0, 2) if self._req_count else 0.0,
                "avgLatencyMs": avg_ms,
                "p95LatencyMs": p95_ms,
                "statusCounts": dict(self._status_counts),
                "topEndpoints": slowest,
            }

    def _allow_request(self, client_ip: str, bucket_kind: str, limit: int) -> bool:
        now = time.time()
        key = (client_ip, bucket_kind)
        with self._lock:
            dq = self._buckets.get(key)
            if dq is None:
                dq = deque()
                self._buckets[key] = dq
            while dq and now - dq[0] > 60.0:
                dq.popleft()
            if len(dq) >= limit:
                return False
            dq.append(now)
            # Keep memory bounded
            if len(self._buckets) > 2000:
                self._buckets.clear()
            return True

    async def dispatch(self, request: Request, call_next):
        raw_req_id = request.headers.get("X-Request-ID", "")
        req_id = raw_req_id if _SAFE_REQ_ID_RE.match(raw_req_id) else secrets.token_hex(8)
        request.state.request_id = req_id

        # 1. Body size check (skip streaming endpoints)
        cl = request.headers.get("content-length")
        if cl and cl.isdigit() and int(cl) > MAX_BODY_BYTES:
            return JSONResponse(
                status_code=413,
                content={"detail": f"Request payload exceeds {MAX_BODY_BYTES // (1024 * 1024)} MB safety limit."},
                headers={"X-Request-ID": req_id},
            )

        # 2. Per-IP sliding-window rate limiting
        client_ip = request.client.host if request.client else "unknown"
        path = request.url.path
        if path.startswith("/api/") and not path.endswith("/stream"):
            is_login = path == "/api/auth/login"
            limit = self.login_limit_per_min if is_login else self.rate_limit_per_min
            if not self._allow_request(client_ip, "login" if is_login else "api", limit):
                try:
                    from ..db import database as db

                    db.record_security_event(
                        category="RATE_LIMIT_EXCEEDED",
                        severity="MEDIUM",
                        actor=client_ip,
                        resource=path,
                        request_id=req_id,
                        description=f"Exceeded {'login' if is_login else 'API'} rate limit ({limit}/min).",
                        source="middleware",
                        dedup_key=f"rl:{client_ip}:{'login' if is_login else 'api'}",
                    )
                except Exception:
                    pass
                return JSONResponse(
                    status_code=429,
                    content={"detail": "Rate limit exceeded. Please wait before retrying."},
                    headers={"X-Request-ID": req_id, "Retry-After": "30"},
                )

        t0 = time.perf_counter()
        response = await call_next(request)
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        if path.startswith("/api/"):
            with self._stats_lock:
                self._req_count += 1
                if response.status_code >= 500:
                    self._err_count += 1
                self._status_counts[response.status_code] = self._status_counts.get(response.status_code, 0) + 1
                self._recent_latency_ms.append(elapsed_ms)
                ps = self._path_stats.get(path)
                if ps is None:
                    self._path_stats[path] = [1.0, elapsed_ms, elapsed_ms]
                else:
                    ps[0] += 1.0
                    ps[1] += elapsed_ms
                    if elapsed_ms > ps[2]:
                        ps[2] = elapsed_ms
                if len(self._path_stats) > 200:
                    self._path_stats.clear()
        # 3. Standard security & observability headers
        response.headers["X-Request-ID"] = req_id
        response.headers["X-Response-Time-Ms"] = f"{elapsed_ms:.2f}"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        if path.startswith("/api/auth") or path.startswith("/api/security"):
            response.headers["Cache-Control"] = "no-store"
        return response
