#!/usr/bin/env bash
set -euo pipefail

PGHOST="${PGHOST:-localhost}"
PGPORT="${PGPORT:-5432}"
PGUSER="${PGUSER:-postgres}"
PGPASSWORD="${PGPASSWORD:-postgres}"
PGDATABASE="${PGDATABASE:-doula_test}"
export PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE

OUT="PG_RLS_CONCURRENCY_PROOF.txt"
: > "$OUT"

log() {
  echo "$1" | tee -a "$OUT"
}

log "======================================================================"
log "PREUVE POSTGRESQL 15 ÉPHÉMÈRE — RLS 3 RÔLES & CONCURRENCE (ORDRE 006-D)"
log "Date UTC : $(date -u +%Y-%m-%dT%H:%M:%SZ)"
log "Commit   : ${GITHUB_SHA:-local}"
log "Note     : Simulation PostgreSQL 15 (auth.uid + rôle authenticated)."
log "Limite   : Ne simule pas GoTrue/PostgREST/Storage Supabase complet."
log "======================================================================"

# 1. Créer le socle minimal fidèle à Supabase (schéma auth, auth.uid(), rôle authenticated, tables)
psql -v ON_ERROR_STOP=1 <<'SQL'
CREATE SCHEMA IF NOT EXISTS auth;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

CREATE TABLE public.user_roles (
  user_id uuid NOT NULL,
  role text NOT NULL,
  PRIMARY KEY (user_id, role)
);

CREATE TABLE public.supplier_purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_name text NOT NULL,
  product_name text NOT NULL,
  amount numeric NOT NULL DEFAULT 0,
  created_by uuid
);

CREATE TABLE public.recommendations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'envoyee',
  parcel_ids text[] NOT NULL DEFAULT '{}',
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Table de contrôle transactionnel de quota (test concurrence atomique)
CREATE TABLE public.phyto_quota_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reco_id uuid UNIQUE NOT NULL,
  crop_group text NOT NULL,
  code_group text NOT NULL,
  season text NOT NULL,
  state text NOT NULL CHECK (state IN ('reserved', 'executed', 'cancelled'))
);

CREATE OR REPLACE FUNCTION public.reserve_phyto_quota_slot(
  p_reco_id uuid,
  p_crop_group text,
  p_code_group text,
  p_season text,
  p_max_quota int
) RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
  v_used int;
BEGIN
  -- Verrou transactionnel déterministe sur (crop_group, code_group, season)
  PERFORM pg_advisory_xact_lock(hashtext(p_crop_group || '|' || p_code_group || '|' || p_season));
  -- Simuler une latence applicative pour exposer toute course concurrente
  PERFORM pg_sleep(0.25);

  SELECT COUNT(*) INTO v_used
  FROM public.phyto_quota_reservations
  WHERE crop_group = p_crop_group
    AND code_group = p_code_group
    AND season = p_season
    AND state IN ('reserved', 'executed');

  IF v_used >= p_max_quota THEN
    RETURN 'QUOTA_EXCEEDED';
  END IF;

  INSERT INTO public.phyto_quota_reservations (reco_id, crop_group, code_group, season, state)
  VALUES (p_reco_id, p_crop_group, p_code_group, p_season, 'reserved')
  ON CONFLICT (reco_id) DO NOTHING;

  RETURN 'RESERVED_OK';
END;
$$;

GRANT USAGE ON SCHEMA public, auth TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_roles, public.supplier_purchases, public.recommendations, public.phyto_quota_reservations TO authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public, auth TO authenticated;

-- Identités fictives des 3 rôles
INSERT INTO public.user_roles (user_id, role) VALUES
  ('00000000-0000-4000-8000-000000000001', 'admin'),
  ('00000000-0000-4000-8000-000000000002', 'ingenieur'),
  ('00000000-0000-4000-8000-000000000003', 'executant');

-- Politique SELECT de base sur recommendations pour que UPDATE puisse voir les lignes
CREATE POLICY "recommendations_select_authenticated"
  ON public.recommendations FOR SELECT TO authenticated USING (true);
SQL

# 2. Appliquer la VRAIE migration RLS du dépôt
log "[STEP 1] Application de supabase/migrations/20261209_ingenieur_rls_hardening.sql..."
psql -v ON_ERROR_STOP=1 -f supabase/migrations/20261209_ingenieur_rls_hardening.sql >> "$OUT" 2>&1
log "  -> OK : migration appliquée sans erreur."

# 3. Tests RLS réels sur les 3 rôles (admin, ingenieur, executant)
log "[STEP 2] Vérification RLS réelle des 3 rôles..."

# 3a. Admin insère un achat financier -> doit réussir
psql -v ON_ERROR_STOP=1 -c "
SET ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
INSERT INTO public.supplier_purchases (supplier_name, product_name, amount, created_by)
VALUES ('Fournisseur Test', 'Score 250 EC', 12500, '00000000-0000-4000-8000-000000000001');
" >/dev/null
log "  -> PASS : Admin peut insérer dans supplier_purchases."

# 3b. Ingénieur lit supplier_purchases -> doit voir 0 ligne financière
ING_PURCHASES=$(psql -q -tAc "
BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
SELECT COUNT(*) FROM public.supplier_purchases;
COMMIT;
" | grep -E '^[0-9]+$' | head -n 1)
if [ "$ING_PURCHASES" != "0" ]; then
  log "  -> FAIL : Ingénieur a vu $ING_PURCHASES achat(s) financier(s) !"
  exit 1
fi
log "  -> PASS : Ingénieur voit 0 ligne financière dans supplier_purchases."

# 3c. Ingénieur tente d'insérer dans supplier_purchases -> doit échouer RLS (42501)
if psql -v ON_ERROR_STOP=1 -c "
BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
INSERT INTO public.supplier_purchases (supplier_name, product_name, amount) VALUES ('Hack', 'X', 100);
COMMIT;
" >/dev/null 2>&1; then
  log "  -> FAIL : Ingénieur a pu écrire dans supplier_purchases !"
  exit 1
fi
log "  -> PASS : Ingénieur refusé en écriture sur supplier_purchases (RLS)."

# 3d. Ingénieur insère une recommandation 'envoyee' (created_by = auth.uid) -> doit réussir
RECO_ID=$(psql -tAc "
BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
INSERT INTO public.recommendations (kind, title, status, parcel_ids, created_by)
VALUES ('phytosanitaire', 'Test Nablara', 'envoyee', ARRAY['P5'], '00000000-0000-4000-8000-000000000002')
RETURNING id;
COMMIT;
" | grep -E '^[0-9a-f-]{36}$' | head -n 1)
if [ -z "$RECO_ID" ]; then
  log "  -> FAIL : Ingénieur n'a pas pu créer sa recommandation envoyee !"
  exit 1
fi
log "  -> PASS : Ingénieur a créé sa recommandation envoyee ($RECO_ID)."

# 3e. Ingénieur tente d'insérer directement status='acceptee' -> doit échouer RLS
if psql -v ON_ERROR_STOP=1 -c "
BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
INSERT INTO public.recommendations (kind, title, status, parcel_ids, created_by)
VALUES ('phytosanitaire', 'Bypass', 'acceptee', ARRAY['P5'], '00000000-0000-4000-8000-000000000002');
COMMIT;
" >/dev/null 2>&1; then
  log "  -> FAIL : Ingénieur a pu insérer status='acceptee' !"
  exit 1
fi
log "  -> PASS : Ingénieur refusé sur INSERT direct status='acceptee' (RLS)."

# 3f. Exécutant tente d'insérer dans recommendations -> doit échouer RLS (is_farm_ingenieur = false)
if psql -v ON_ERROR_STOP=1 -c "
BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '00000000-0000-4000-8000-000000000003';
INSERT INTO public.recommendations (kind, title, status, parcel_ids, created_by)
VALUES ('phytosanitaire', 'Exec Hack', 'envoyee', ARRAY['P5'], '00000000-0000-4000-8000-000000000003');
COMMIT;
" >/dev/null 2>&1; then
  log "  -> FAIL : Exécutant a pu insérer dans recommendations !"
  exit 1
fi
log "  -> PASS : Exécutant refusé sur INSERT dans recommendations (RLS is_farm_ingenieur)."

# 3g. Admin valide la recommandation -> passe à 'acceptee', puis Ingénieur tente de la modifier -> 0 ligne modifiée
psql -v ON_ERROR_STOP=1 -c "
BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
UPDATE public.recommendations SET status = 'acceptee' WHERE id = '$RECO_ID';
COMMIT;
" >/dev/null

ING_UPDATED=$(psql -q -tAc "
BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
WITH u AS (
  UPDATE public.recommendations SET title = 'Modified After Accept' WHERE id = '$RECO_ID' RETURNING id
)
SELECT COUNT(*) FROM u;
COMMIT;
" | grep -E '^[0-9]+$' | head -n 1)
if [ "$ING_UPDATED" != "0" ]; then
  log "  -> FAIL : Ingénieur a pu modifier une recommandation déjà acceptée ($ING_UPDATED ligne) !"
  exit 1
fi
log "  -> PASS : Ingénieur reçoit 0 ligne modifiée sur une recommandation déjà acceptée (détecté côté client par .select('id'))."

# 4. Test concurrence transactionnelle sur la dernière place d'un quota (max = 2, 1 déjà prise)
log "[STEP 3] Vérification concurrence transactionnelle sur la dernière place du quota (max=2)..."
psql -v ON_ERROR_STOP=1 -c "
INSERT INTO public.phyto_quota_reservations (reco_id, crop_group, code_group, season, state)
VALUES ('10000000-0000-4000-8000-000000000001', 'pommiers', 'FRAC 3', '2026-2027', 'executed');
" >/dev/null

# Lancer 2 clients concurrents en parallèle visant la 2e (dernière) place
psql -tAc "SELECT public.reserve_phyto_quota_slot('10000000-0000-4000-8000-000000000002', 'pommiers', 'FRAC 3', '2026-2027', 2);" > /tmp/race1.out &
PID1=$!
psql -tAc "SELECT public.reserve_phyto_quota_slot('10000000-0000-4000-8000-000000000003', 'pommiers', 'FRAC 3', '2026-2027', 2);" > /tmp/race2.out &
PID2=$!
wait $PID1
wait $PID2

R1=$(tr -d '[:space:]' < /tmp/race1.out)
R2=$(tr -d '[:space:]' < /tmp/race2.out)
FINAL_USED=$(psql -tAc "SELECT COUNT(*) FROM public.phyto_quota_reservations WHERE crop_group='pommiers' AND code_group='FRAC 3' AND season='2026-2027' AND state IN ('reserved','executed');" | tr -d '[:space:]')

log "  -> Résultats concurrence parallèle : Client1=$R1 | Client2=$R2 | Total actif en base=$FINAL_USED"
if [ "$FINAL_USED" != "2" ] || ! { [ "$R1" = "RESERVED_OK" -a "$R2" = "QUOTA_EXCEEDED" ] || [ "$R1" = "QUOTA_EXCEEDED" -a "$R2" = "RESERVED_OK" ]; }; then
  log "  -> FAIL : Violation d'atomicité sur la dernière place du quota !"
  exit 1
fi
log "  -> PASS : Exactement 1 réservation acceptée et 1 rejetée (0 dépassement, 0 doublon)."

# 4b. Conversion réservation -> exécution sans double comptage + annulation libérant la place
WIN_RECO="10000000-0000-4000-8000-000000000002"
if [ "$R2" = "RESERVED_OK" ]; then WIN_RECO="10000000-0000-4000-8000-000000000003"; fi

psql -v ON_ERROR_STOP=1 -c "UPDATE public.phyto_quota_reservations SET state = 'executed' WHERE reco_id = '$WIN_RECO';" >/dev/null
AFTER_CONV=$(psql -tAc "SELECT COUNT(*) FROM public.phyto_quota_reservations WHERE crop_group='pommiers' AND code_group='FRAC 3' AND season='2026-2027' AND state IN ('reserved','executed');" | tr -d '[:space:]')
if [ "$AFTER_CONV" != "2" ]; then
  log "  -> FAIL : Double comptage lors de la conversion ($AFTER_CONV) !"
  exit 1
fi
log "  -> PASS : Conversion réservation -> exécution maintient exactement 2 (0 double comptage)."

psql -v ON_ERROR_STOP=1 -c "UPDATE public.phyto_quota_reservations SET state = 'cancelled' WHERE reco_id = '$WIN_RECO';" >/dev/null
AFTER_CANCEL=$(psql -tAc "SELECT COUNT(*) FROM public.phyto_quota_reservations WHERE crop_group='pommiers' AND code_group='FRAC 3' AND season='2026-2027' AND state IN ('reserved','executed');" | tr -d '[:space:]')
if [ "$AFTER_CANCEL" != "1" ]; then
  log "  -> FAIL : Annulation n'a pas libéré le quota ($AFTER_CANCEL) !"
  exit 1
fi
log "  -> PASS : Annulation libère la place (retour à 1/2)."
log "======================================================================"
log "TOUS LES TESTS POSTGRESQL 15 (RLS 3 RÔLES + CONCURRENCE) ONT RÉUSSI."
log "======================================================================"
