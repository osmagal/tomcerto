# TomCerto

Sistema para definição inteligente de tonalidades musicais, transposição automática no Cifra Club, sugestão de capotraste e salas de ensaio em tempo real usando **Supabase** (PostgreSQL + Auth + Realtime).

## Estrutura do Monorepo

- `supabase/migrations/001_initial_schema.sql` — Schema PostgreSQL, índices, políticas RLS e publicação Supabase Realtime.
- `backend/` — API REST em FastAPI + motor de teoria musical, transposição por percentis, calculadora de capotraste, `CifraClubLinkBuilder` e alinhamento DTW à capella.
- `worker/` — Worker Python DSP/ML (`yt-dlp`, `demucs`, `librosa`, Krumhansl-Schmuckler) com `Dockerfile`.
- `frontend/` — PWA React + TypeScript + Tailwind CSS + `pitchy` + Web Share Target (`manifest.webmanifest`).

## Como Rodar Localmente

1. **Supabase**: Crie um projeto no Supabase e execute `supabase/migrations/001_initial_schema.sql` no SQL Editor.
2. **Variáveis de Ambiente**: Copie `.env.example` para `.env` e preencha `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET` e `REDIS_URL`.
3. **Backend**:
   ```bash
   cd backend
   .venv/bin/uvicorn app.main:app --reload
   ```
4. **Worker DSP**:
   ```bash
   docker build -f worker/Dockerfile -t tomcerto-worker .
   docker run --env-file .env tomcerto-worker
   ```
5. **Frontend PWA**:
   ```bash
   cd frontend
   npm run dev
   ```
