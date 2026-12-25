# ATLAS Backend — Production Dockerfile (Modular Monolith)
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

# Minimal system deps for OpenCV headless & healthcheck
RUN apt-get update && apt-get install -y --no-install-recommends \
    libglib2.0-0 libsm6 libxext6 libxrender1 curl \
    && rm -rf /var/lib/apt/lists/*

# Non-root runtime user
RUN groupadd -r atlas && useradd -r -g atlas -m atlas

WORKDIR /app
COPY requirements.txt .
RUN pip install --upgrade pip && pip install -r requirements.txt

COPY app ./app
COPY scripts ./scripts
COPY models ./models
RUN mkdir -p /app/data/evidence && chown -R atlas:atlas /app

USER atlas
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD sh -c 'curl -fsS "http://127.0.0.1:${PORT:-8000}/health" || exit 1'

# Single worker preserves in-process capture/signal/WS managers & SQLite WAL safely.
# Reads $PORT dynamically (compatible with Oracle Cloud, Render, Railway, Fly.io).
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips='*'"]
