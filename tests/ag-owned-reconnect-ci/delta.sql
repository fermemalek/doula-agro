-- TEST ONLY. Additive isolated legacy-shaped task row + separate receipt. No live migration.
BEGIN;
DO $$ BEGIN IF current_database()<>'ag_tenant_fictive_review' OR inet_server_addr() IS DISTINCT FROM inet '127.0.0.1' OR current_setting('fm.tenant_fixture_install',true) IS DISTINCT FROM 'reviewed-disposable-only' OR current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999 OR to_regnamespace('ag_legacy_fixture') IS NOT NULL THEN RAISE EXCEPTION 'fixture refused'; END IF; END $$;
CREATE SCHEMA ag_legacy_fixture AUTHORIZATION ag_tf_data_owner;
CREATE SCHEMA ag_legacy_fixture_api AUTHORIZATION ag_tf_data_owner;
CREATE ROLE ag_legacy_rpc NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT NOCREATEROLE NOCREATEDB NOREPLICATION;
REVOKE ALL ON SCHEMA ag_legacy_fixture,ag_legacy_fixture_api FROM PUBLIC;
GRANT USAGE ON SCHEMA ag_legacy_fixture TO ag_tf_writer;
GRANT USAGE ON SCHEMA ag_legacy_fixture_api TO ag_legacy_rpc;
CREATE TYPE ag_legacy_fixture.task_kind AS ENUM ('generale','irrigation','fertilisation','pulverisation','maintenance','recolte','correction_anomalie');
CREATE TYPE ag_legacy_fixture.task_priority AS ENUM ('basse','normale','haute','urgente');
CREATE TYPE ag_legacy_fixture.task_status AS ENUM ('a_faire','en_cours','fait','rejete','annule');
CREATE TABLE ag_legacy_fixture.parcels(id text PRIMARY KEY);
CREATE TABLE ag_legacy_fixture.alerts(id uuid PRIMARY KEY);
-- __LEGACY_SHAPE__ injected by runner from verified exact source extraction.
CREATE TABLE ag_legacy_fixture.capability(token_hash text PRIMARY KEY CHECK(token_hash~'^[0-9a-f]{64}$'),sid uuid NOT NULL UNIQUE,subject uuid NOT NULL);
CREATE TABLE ag_legacy_fixture.receipt(command_key uuid PRIMARY KEY,provisional_id uuid NOT NULL UNIQUE,result_id uuid NOT NULL UNIQUE,actor uuid NOT NULL,farm_id uuid NOT NULL,sid uuid NOT NULL,generation bigint NOT NULL,epoch bigint NOT NULL,canonical_body jsonb NOT NULL,body_sha256 text NOT NULL CHECK(body_sha256=encode(sha256(convert_to(canonical_body::text,'UTF8')),'hex')),projection jsonb NOT NULL,decided_at timestamptz NOT NULL DEFAULT clock_timestamp(),CHECK(command_key<>result_id AND command_key<>provisional_id AND result_id<>provisional_id));
CREATE TABLE ag_legacy_fixture.alias(id uuid PRIMARY KEY,kind text NOT NULL CHECK(kind IN('command','provisional','result')),command_key uuid NOT NULL);
DO $$ DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['parcels','alerts','tasks','capability','receipt','alias'] LOOP EXECUTE format('ALTER TABLE ag_legacy_fixture.%I OWNER TO ag_tf_data_owner',t);EXECUTE format('ALTER TABLE ag_legacy_fixture.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE ag_legacy_fixture.%I FORCE ROW LEVEL SECURITY',t);END LOOP;END$$;
REVOKE ALL ON ALL TABLES IN SCHEMA ag_legacy_fixture FROM PUBLIC,ag_legacy_rpc;
GRANT SELECT ON ag_legacy_fixture.capability TO ag_tf_writer;
GRANT SELECT ON ag_legacy_fixture.tasks,ag_legacy_fixture.receipt TO ag_tf_writer;
GRANT INSERT(id,farm_id,title,description,assigned_to,created_by) ON ag_legacy_fixture.tasks TO ag_tf_writer;
GRANT INSERT(command_key,provisional_id,result_id,actor,farm_id,sid,generation,epoch,canonical_body,body_sha256,projection) ON ag_legacy_fixture.receipt TO ag_tf_writer;
GRANT INSERT(id,kind,command_key) ON ag_legacy_fixture.alias TO ag_tf_writer;
GRANT SELECT ON ag_legacy_fixture.alias TO ag_tf_writer;
CREATE POLICY cap_read ON ag_legacy_fixture.capability FOR SELECT TO ag_tf_writer USING(token_hash=current_setting('fm.legacy.token_hash',true));
CREATE POLICY tasks_read ON ag_legacy_fixture.tasks FOR SELECT TO ag_tf_writer USING(id=nullif(current_setting('fm.tf.result',true),'')::uuid AND farm_id=nullif(current_setting('fm.tf.farm',true),'')::uuid AND created_by=nullif(current_setting('fm.tf.actor',true),'')::uuid);
CREATE POLICY tasks_add ON ag_legacy_fixture.tasks FOR INSERT TO ag_tf_writer WITH CHECK(id=nullif(current_setting('fm.tf.result',true),'')::uuid AND farm_id=nullif(current_setting('fm.tf.farm',true),'')::uuid AND created_by=nullif(current_setting('fm.tf.actor',true),'')::uuid AND assigned_to=created_by AND kind='generale' AND priority='normale' AND status='a_faire' AND due_date IS NULL AND parcel_id IS NULL AND linked_alert_id IS NULL AND recurrence IS NULL AND reject_reason IS NULL);
CREATE POLICY receipt_read ON ag_legacy_fixture.receipt FOR SELECT TO ag_tf_writer USING(command_key=nullif(current_setting('fm.tf.key',true),'')::uuid AND actor=nullif(current_setting('fm.tf.actor',true),'')::uuid AND farm_id=nullif(current_setting('fm.tf.farm',true),'')::uuid);
CREATE POLICY receipt_add ON ag_legacy_fixture.receipt FOR INSERT TO ag_tf_writer WITH CHECK(command_key=nullif(current_setting('fm.tf.key',true),'')::uuid AND actor=nullif(current_setting('fm.tf.actor',true),'')::uuid AND farm_id=nullif(current_setting('fm.tf.farm',true),'')::uuid AND sid=nullif(current_setting('fm.tf.mock_sid',true),'')::uuid AND generation=nullif(current_setting('fm.tf.generation',true),'')::bigint AND epoch=nullif(current_setting('fm.tf.epoch',true),'')::bigint AND provisional_id=nullif(current_setting('fm.tf.provisional',true),'')::uuid AND result_id=nullif(current_setting('fm.tf.result',true),'')::uuid);
CREATE POLICY alias_add ON ag_legacy_fixture.alias FOR INSERT TO ag_tf_writer WITH CHECK(command_key=nullif(current_setting('fm.tf.key',true),'')::uuid AND ((kind='command' AND id=command_key) OR (kind='provisional' AND id=nullif(current_setting('fm.tf.provisional',true),'')::uuid) OR (kind='result' AND id=nullif(current_setting('fm.tf.result',true),'')::uuid)));
CREATE POLICY alias_read ON ag_legacy_fixture.alias FOR SELECT TO ag_tf_writer USING(command_key=nullif(current_setting('fm.tf.key',true),'')::uuid);
-- Lock the actual session after farm/membership; writer cannot modify it.
GRANT UPDATE(sid) ON ag_tenant_fixture.mock_session TO ag_tf_writer;
CREATE POLICY legacy_session_lock ON ag_tenant_fixture.mock_session FOR UPDATE TO ag_tf_writer USING(sid=nullif(current_setting('fm.tf.mock_sid',true),'')::uuid AND subject=nullif(current_setting('fm.tf.mock_sub',true),'')::uuid) WITH CHECK(false);
CREATE POLICY legacy_session_no_write ON ag_tenant_fixture.mock_session AS RESTRICTIVE FOR UPDATE TO ag_tf_writer USING(true) WITH CHECK(false);
CREATE FUNCTION ag_legacy_fixture.resolve_token(p_token text) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER VOLATILE SET search_path=pg_catalog AS $$ DECLARE x record; BEGIN
 PERFORM ag_tenant_fixture.require_gate();
 IF p_token IS NULL OR p_token !~ '^[0-9a-f]{64}$' THEN RAISE insufficient_privilege USING MESSAGE='fixture request denied'; END IF;
 PERFORM set_config('fm.legacy.token_hash',encode(sha256(convert_to(p_token,'UTF8')),'hex'),true);
 SELECT sid,subject INTO x FROM ag_legacy_fixture.capability;
 IF NOT FOUND THEN RAISE insufficient_privilege USING MESSAGE='fixture request denied'; END IF;
 PERFORM set_config('fm.tf.mock_sid',x.sid::text,true); PERFORM set_config('fm.tf.mock_sub',x.subject::text,true);
 RETURN ag_tenant_fixture.mock_actor();
END$$;
CREATE FUNCTION ag_legacy_fixture.lock_session() RETURNS void LANGUAGE plpgsql SECURITY INVOKER VOLATILE SET search_path=pg_catalog AS $$ DECLARE x record; BEGIN
 SELECT sid,subject,active,not_after INTO x FROM ag_tenant_fixture.mock_session WHERE sid=nullif(current_setting('fm.tf.mock_sid',true),'')::uuid AND subject=nullif(current_setting('fm.tf.mock_sub',true),'')::uuid FOR SHARE;
 IF NOT FOUND OR NOT x.active OR x.not_after<=clock_timestamp() THEN RAISE insufficient_privilege USING MESSAGE='fixture request denied'; END IF;
END$$;
-- Exact initial projection contains all legacy row fields; timestamps from committed insert.
CREATE FUNCTION ag_legacy_fixture.verify_pair() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$ DECLARE rid uuid; BEGIN
 IF TG_TABLE_NAME='tasks' THEN rid:=NEW.id; ELSE rid:=NEW.result_id; END IF;
 IF NOT EXISTS(SELECT 1 FROM ag_legacy_fixture.tasks t JOIN ag_legacy_fixture.receipt r ON r.result_id=t.id WHERE t.id=rid AND r.actor=t.created_by AND r.farm_id=t.farm_id AND r.projection=to_jsonb(t) AND r.canonical_body->>'title'=t.title AND r.canonical_body->'description'=to_jsonb(t.description) AND (SELECT count(*) FROM ag_legacy_fixture.alias x WHERE x.command_key=r.command_key)=3) THEN RAISE EXCEPTION 'legacy receipt pair incomplete'; END IF;
 RETURN NULL;
END$$;
CREATE CONSTRAINT TRIGGER legacy_task_pair AFTER INSERT ON ag_legacy_fixture.tasks DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ag_legacy_fixture.verify_pair();
CREATE CONSTRAINT TRIGGER legacy_receipt_pair AFTER INSERT ON ag_legacy_fixture.receipt DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ag_legacy_fixture.verify_pair();
CREATE FUNCTION ag_legacy_fixture_api.authorize_task(p_token text,p_farm uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER VOLATILE SET search_path=pg_catalog AS $$ DECLARE a uuid;g bigint;e bigint;sid uuid; BEGIN
 a:=ag_legacy_fixture.resolve_token(p_token); sid:=current_setting('fm.tf.mock_sid')::uuid;
 PERFORM ag_tenant_fixture.reset_scope(a,p_farm,NULL,NULL,NULL,NULL,NULL);
 SELECT generation INTO g FROM ag_tenant_fixture.membership WHERE farm_id=p_farm AND user_id=a;
 SELECT authority_epoch INTO e FROM ag_tenant_fixture.farm_registry WHERE farm_id=p_farm;
 PERFORM ag_tenant_fixture.lock_authority(a,p_farm,g,e,false);PERFORM ag_legacy_fixture.lock_session();
 RETURN jsonb_build_object('uid',a,'farm',p_farm,'role','admin','sid',sid,'generation',g,'epoch',e,'fictive',true);
END$$;
CREATE FUNCTION ag_legacy_fixture_api.create_task(p_token text,p_farm uuid,p_actor uuid,p_sid uuid,p_generation bigint,p_epoch bigint,p_key uuid,p_provisional uuid,p_body jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER VOLATILE SET search_path=pg_catalog AS $$
DECLARE a uuid;sid uuid;calc jsonb;h text; r record;rid uuid;proj jsonb;replayed boolean:=false;
BEGIN
 a:=ag_legacy_fixture.resolve_token(p_token);sid:=current_setting('fm.tf.mock_sid')::uuid;
 IF a IS DISTINCT FROM p_actor OR sid IS DISTINCT FROM p_sid THEN RAISE insufficient_privilege USING MESSAGE='fixture request denied';END IF;
 PERFORM ag_tenant_fixture.reset_scope(a,p_farm,p_generation,p_epoch,p_key,p_provisional,NULL);
 PERFORM ag_tenant_fixture.lock_authority(a,p_farm,p_generation,p_epoch,true);PERFORM ag_legacy_fixture.lock_session();
 IF p_key IS NULL OR p_provisional IS NULL OR p_key=p_provisional OR p_body IS NULL OR jsonb_typeof(p_body)<>'object' OR NOT(p_body ?& ARRAY['title','description']) OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_body) k WHERE k NOT IN('title','description')) OR jsonb_typeof(p_body->'title') IS DISTINCT FROM 'string' OR p_body->>'title' !~ '^FICTIVE [A-Za-z0-9 _-]+$' OR length(p_body->>'title')>80 OR jsonb_typeof(p_body->'description') IS DISTINCT FROM 'string' OR p_body->>'description' !~ '^FICTIVE [A-Za-z0-9 _-]+$' OR length(p_body->>'description')>120 THEN RAISE EXCEPTION 'invalid synthetic task';END IF;
 calc:=jsonb_build_object('schema','FICTIVE_LEGACY_TASK_RECEIPT_V1','operation','task.create.v1','uid',a,'farm',p_farm,'role','admin','sid',sid,'generation',p_generation,'epoch',p_epoch,'key',p_key,'provisional',p_provisional,'base','ABSENT','title',p_body->'title','description',p_body->'description');h:=encode(sha256(convert_to(calc::text,'UTF8')),'hex');
 SELECT * INTO r FROM ag_legacy_fixture.receipt WHERE command_key=p_key;
 IF FOUND THEN
  IF r.canonical_body IS DISTINCT FROM calc OR r.body_sha256<>h THEN RAISE insufficient_privilege USING MESSAGE='fixture request denied';END IF;rid:=r.result_id;replayed:=true;PERFORM set_config('fm.tf.result',rid::text,true);
 ELSE
  rid:=gen_random_uuid();PERFORM set_config('fm.tf.result',rid::text,true);
  BEGIN
   INSERT INTO ag_legacy_fixture.alias(id,kind,command_key) VALUES(p_key,'command',p_key),(p_provisional,'provisional',p_key),(rid,'result',p_key);
   INSERT INTO ag_legacy_fixture.tasks(id,farm_id,title,description,assigned_to,created_by) VALUES(rid,p_farm,p_body->>'title',p_body->>'description',a,a);
   IF current_setting('fm.legacy.inject_abort',true)='after_task' THEN RAISE EXCEPTION 'fixture cut after task'; END IF;
   SELECT to_jsonb(t) INTO proj FROM ag_legacy_fixture.tasks t WHERE id=rid;
   INSERT INTO ag_legacy_fixture.receipt(command_key,provisional_id,result_id,actor,farm_id,sid,generation,epoch,canonical_body,body_sha256,projection) VALUES(p_key,p_provisional,rid,a,p_farm,sid,p_generation,p_epoch,calc,h,proj);
   IF current_setting('fm.legacy.inject_abort',true)='after_receipt' THEN RAISE EXCEPTION 'fixture cut after receipt'; END IF;
   SET CONSTRAINTS ag_legacy_fixture.legacy_task_pair,ag_legacy_fixture.legacy_receipt_pair IMMEDIATE;
  EXCEPTION WHEN unique_violation THEN RAISE insufficient_privilege USING MESSAGE='fixture request denied';END;
 END IF;
 SELECT * INTO r FROM ag_legacy_fixture.receipt WHERE command_key=p_key AND result_id=rid;
 IF NOT FOUND OR r.canonical_body IS DISTINCT FROM calc OR r.body_sha256<>h OR NOT EXISTS(SELECT 1 FROM ag_legacy_fixture.tasks t WHERE id=rid AND to_jsonb(t)=r.projection) THEN RAISE EXCEPTION 'receipt readback mismatch';END IF;
 PERFORM ag_tenant_fixture.lock_authority(a,p_farm,p_generation,p_epoch,true);PERFORM ag_legacy_fixture.lock_session();
 RETURN jsonb_build_object('schema','FICTIVE_LEGACY_TASK_RECEIPT_V1','receiptSchemaVersion',1,'key',r.command_key,'provisional',r.provisional_id,'resultId',r.result_id,'canonical',r.canonical_body,'canonicalText',r.canonical_body::text,'bodyHash',r.body_sha256,'projection',r.projection,'replayed',replayed,'fictive',true);
END$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA ag_legacy_fixture,ag_legacy_fixture_api FROM PUBLIC,ag_legacy_rpc;
GRANT EXECUTE ON FUNCTION ag_legacy_fixture.resolve_token(text),ag_legacy_fixture.lock_session(),ag_legacy_fixture.verify_pair() TO ag_tf_writer;
ALTER FUNCTION ag_legacy_fixture.resolve_token(text) OWNER TO ag_tf_data_owner;
ALTER FUNCTION ag_legacy_fixture.lock_session() OWNER TO ag_tf_data_owner;
ALTER FUNCTION ag_legacy_fixture.verify_pair() OWNER TO ag_tf_data_owner;
ALTER FUNCTION ag_legacy_fixture_api.authorize_task(text,uuid) OWNER TO ag_tf_writer;
ALTER FUNCTION ag_legacy_fixture_api.create_task(text,uuid,uuid,uuid,bigint,bigint,uuid,uuid,jsonb) OWNER TO ag_tf_writer;
GRANT EXECUTE ON FUNCTION ag_legacy_fixture_api.authorize_task(text,uuid),ag_legacy_fixture_api.create_task(text,uuid,uuid,uuid,bigint,bigint,uuid,uuid,jsonb) TO ag_legacy_rpc;
COMMIT;
