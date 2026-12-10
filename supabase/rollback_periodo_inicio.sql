-- TOUL · Rollback de deploy_periodo_inicio.sql
-- El Inicio sigue funcionando sin la columna: usa la copia guardada en el equipo.
BEGIN;
DROP FUNCTION IF EXISTS public.toul_guardar_periodo_inicio(text);
ALTER TABLE public.store_members DROP CONSTRAINT IF EXISTS store_members_inicio_periodo_ck;
ALTER TABLE public.store_members DROP COLUMN IF EXISTS inicio_periodo;
COMMIT;
NOTIFY pgrst, 'reload schema';
