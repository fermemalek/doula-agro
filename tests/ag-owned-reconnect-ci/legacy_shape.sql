-- Exact source a787 tasks column DDL; only schema qualification changed; FKs target empty fixture stubs.
CREATE TABLE IF NOT EXISTS ag_legacy_fixture.tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',
  parcel_id text REFERENCES ag_legacy_fixture.parcels(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text,
  kind ag_legacy_fixture.task_kind NOT NULL DEFAULT 'generale',
  priority ag_legacy_fixture.task_priority NOT NULL DEFAULT 'normale',
  status ag_legacy_fixture.task_status NOT NULL DEFAULT 'a_faire',
  due_date timestamptz,
  assigned_to uuid,
  created_by uuid NOT NULL,
  linked_alert_id uuid REFERENCES ag_legacy_fixture.alerts(id) ON DELETE SET NULL,
  recurrence jsonb,
  reject_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
