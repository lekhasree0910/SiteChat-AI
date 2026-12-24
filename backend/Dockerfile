# SiteChat AI Backend - Hugging Face Spaces / Docker Deployment
# Matches pinned playwright==1.52.0 so Chromium & system deps are preinstalled.
FROM mcr.microsoft.com/playwright/python:v1.52.0-noble

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    PORT=7860

WORKDIR /app

# Install Python dependencies
COPY requirements.txt .
RUN pip install --upgrade pip && pip install -r requirements.txt

# Copy backend source
COPY . .

# Hugging Face Spaces runs containers as UID 1000 (non-root)
# Ubuntu 24.04 (noble) already has user 'ubuntu' with UID 1000; create only if missing.
RUN (id -u 1000 >/dev/null 2>&1 || useradd -m -u 1000 appuser) \
    && chown -R 1000:1000 /app \
    && chmod -R a+rX /ms-playwright

USER 1000

EXPOSE 7860

CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-7860}"]
