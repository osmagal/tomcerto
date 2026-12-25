FROM python:3.11-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    libsndfile1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY worker/requirements.txt /app/worker/requirements.txt
RUN pip install --no-cache-dir -r /app/worker/requirements.txt

COPY backend/app /app/backend/app
COPY worker /app/worker

ENV PYTHONPATH=/app:/app/backend
CMD ["python", "-m", "worker.main"]
