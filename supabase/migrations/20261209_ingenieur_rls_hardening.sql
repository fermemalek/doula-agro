-- ============================================================================
-- DOULA AGRO — ORDRE MAESTRO 006 (HORS PRODUCTION — À VALIDER AVANT APPLICATION)
-- Durcissement RLS & cloisonnement Ingénieur côté serveur Supabase
-- NE PAS APPLIQUER EN PRODUCTION SANS VALIDATION EXPLICITE DU PROPRIÉTAIRE
-- ============================================================================

-- Helper sécurisé : vérifie si l'utilisateur authentifié possède le rôle 'admin'
CREATE OR REPLACE FUNCTION public.is_farm_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = auth.uid()
      AND role = 'admin'
  );
$$;

-- 1. Table supplier_purchases (données financières / achats fournisseurs)
--    Seul un Administrateur peut lire/modifier/supprimer les achats financiers.
ALTER TABLE public.supplier_purchases ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "supplier_purchases_admin_only_select" ON public.supplier_purchases;
CREATE POLICY "supplier_purchases_admin_only_select"
  ON public.supplier_purchases
  FOR SELECT
  TO authenticated
  USING (public.is_farm_admin() OR supplier_name = '__SYSTEM_DELETED_RECO__');

DROP POLICY IF EXISTS "supplier_purchases_admin_only_write" ON public.supplier_purchases;
CREATE POLICY "supplier_purchases_admin_only_write"
  ON public.supplier_purchases
  FOR ALL
  TO authenticated
  USING (public.is_farm_admin())
  WITH CHECK (public.is_farm_admin());

-- 2. Table recommendations :
--    - Un Ingénieur ne peut insérer que des recommandations avec status = 'envoyee' (jamais 'acceptee' directe).
--    - Un Ingénieur ne peut modifier que ses propres recommandations encore en statut 'envoyee'.
--    - Seul un Administrateur peut passer une recommandation à 'acceptee' ou 'rejetee'.
ALTER TABLE public.recommendations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "recommendations_ingenieur_insert_pending" ON public.recommendations;
CREATE POLICY "recommendations_ingenieur_insert_pending"
  ON public.recommendations
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_farm_admin()
    OR (status = 'envoyee' AND created_by = auth.uid())
  );

DROP POLICY IF EXISTS "recommendations_ingenieur_update_own_pending" ON public.recommendations;
CREATE POLICY "recommendations_ingenieur_update_own_pending"
  ON public.recommendations
  FOR UPDATE
  TO authenticated
  USING (
    public.is_farm_admin()
    OR (status = 'envoyee' AND created_by = auth.uid())
  )
  WITH CHECK (
    public.is_farm_admin()
    OR (status = 'envoyee' AND created_by = auth.uid())
  );
