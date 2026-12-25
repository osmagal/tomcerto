from __future__ import annotations

import json
import os
import time

import redis

from worker.dsp_pipeline import process_job

AUDIO_QUEUE_KEY = "tomcerto:jobs:audio"


def main() -> None:
    redis_url = os.getenv("REDIS_URL", "redis://localhost:6379/0")
    client = redis.from_url(redis_url, decode_responses=True)
    print("TomCerto DSP Worker iniciado. Aguardando jobs...")

    while True:
        try:
            item = client.blpop(AUDIO_QUEUE_KEY, timeout=5)
            if item:
                _, raw_payload = item
                payload = json.loads(raw_payload)
                print(f"Processando job {payload.get('job_id')} (video={payload.get('youtube_video_id')})")
                process_job(payload)
        except Exception as exc:
            print(f"Erro no loop do worker: {exc}")
            time.sleep(2)


if __name__ == "__main__":
    main()
