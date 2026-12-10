-- ══════════════════════════════════════════════════════════════
-- TOUL · Inicio recuerda el periodo elegido, por usuario
-- Corrido por Félix en Supabase el 2026-12-10 (todos quedaron en 'hoy').
-- Solo Hoy / Esta semana / Este mes; las fechas elegidas a mano no se recuerdan.
-- Rollback: supabase/rollback_periodo_inicio.sql
-- ══════════════════════════════════════════════════════════════
BEGIN;

ALTER TABLE public.store_members
  ADD COLUMN IF NOT EXISTS inicio_periodo text NOT NULL DEFAULT 'hoy';

ALTER TABLE public.store_members DROP CONSTRAINT IF EXISTS store_members_inicio_periodo_ck;
ALTER TABLE public.store_members
  ADD CONSTRAINT store_members_inicio_periodo_ck CHECK (inicio_periodo IN ('hoy', 'semana', 'mes'));

-- Cada usuario cambia solo su propio periodo (la tabla no se puede editar directo)
CREATE OR REPLACE FUNCTION public.toul_guardar_periodo_inicio(p_periodo text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sin sesión'; END IF;
  IF p_periodo NOT IN ('hoy', 'semana', 'mes') THEN RAISE EXCEPTION 'Periodo no válido'; END IF;
  UPDATE store_members SET inicio_periodo = p_periodo WHERE user_id = auth.uid();
END;
$$;

REVOKE ALL ON FUNCTION public.toul_guardar_periodo_inicio(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.toul_guardar_periodo_inicio(text) TO authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';

-- Para revisar: todos deben salir en 'hoy'
SELECT inicio_periodo, count(*) FROM store_members GROUP BY 1;
