
-- ============================================================================
-- Permissões explícitas (Grants)
-- ============================================================================
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON
    public.vocal_profiles,
    public.user_song_analyses,
    public.rehearsal_rooms,
    public.rehearsal_room_items
TO authenticated;

GRANT SELECT ON
    public.songs_cache,
    public.processing_jobs
TO authenticated;

GRANT SELECT ON
    public.rehearsal_rooms,
    public.rehearsal_room_items
TO anon;
