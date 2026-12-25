-- Delta Arquitetural 100% Vercel Serverless + Browser DSP
ALTER TABLE public.songs_cache
    ADD COLUMN IF NOT EXISTS analysis_source TEXT NOT NULL DEFAULT 'browser_preview'
        CHECK (analysis_source IN ('browser_preview', 'replicate_webhook', 'crowd_calibrated')),
    ADD COLUMN IF NOT EXISTS preview_audio_url TEXT,
    ADD COLUMN IF NOT EXISTS sample_count INTEGER NOT NULL DEFAULT 1;

ALTER TABLE public.processing_jobs
    ADD COLUMN IF NOT EXISTS external_job_id TEXT UNIQUE;

CREATE INDEX IF NOT EXISTS idx_processing_jobs_external_id
    ON public.processing_jobs(external_job_id)
    WHERE external_job_id IS NOT NULL;
