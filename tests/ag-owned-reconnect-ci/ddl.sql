-- REVIEW ONLY, NOT EXECUTED. Disposable PostgreSQL 17 loopback.
-- Do not run until independent review and separate approval. Not legacy, not Supabase.
BEGIN;
DO $$
BEGIN
 IF current_database()<>'ag_tenant_fictive_review' OR inet_server_addr() IS DISTINCT FROM inet '127.0.0.1'
 OR current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999
 OR current_setting('fm.tenant_fixture_install',true) IS DISTINCT FROM 'reviewed-disposable-only'
 OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolsuper)
 OR to_regnamespace('ag_tenant_fixture') IS NOT NULL OR to_regnamespace('ag_tenant_fixture_api') IS NOT NULL
 OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname LIKE 'ag_tf_%')
 THEN RAISE EXCEPTION 'fixture installation refused'; END IF;
END$$;
CREATE ROLE ag_tf_data_owner NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT NOCREATEROLE NOCREATEDB NOREPLICATION;
CREATE ROLE ag_tf_reader NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT NOCREATEROLE NOCREATEDB NOREPLICATION;
CREATE ROLE ag_tf_writer NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT NOCREATEROLE NOCREATEDB NOREPLICATION;
CREATE ROLE ag_tf_broker NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT NOCREATEROLE NOCREATEDB NOREPLICATION;
CREATE ROLE ag_tf_api NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT NOCREATEROLE NOCREATEDB NOREPLICATION;
CREATE ROLE ag_tf_broker_api NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT NOCREATEROLE NOCREATEDB NOREPLICATION;
CREATE ROLE ag_tf_anon NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT NOCREATEROLE NOCREATEDB NOREPLICATION;
CREATE SCHEMA ag_tenant_fixture AUTHORIZATION ag_tf_data_owner;
CREATE SCHEMA ag_tenant_fixture_api AUTHORIZATION ag_tf_data_owner;
REVOKE ALL ON SCHEMA ag_tenant_fixture,ag_tenant_fixture_api FROM PUBLIC;
GRANT USAGE ON SCHEMA ag_tenant_fixture TO ag_tf_reader,ag_tf_writer,ag_tf_broker;
GRANT USAGE ON SCHEMA ag_tenant_fixture_api TO ag_tf_api,ag_tf_broker_api;
CREATE TABLE ag_tenant_fixture.farm_registry(
 farm_id uuid PRIMARY KEY, marker text NOT NULL CHECK(marker='FICTIVE_TEST_ONLY'),
 active boolean NOT NULL, authority_epoch bigint NOT NULL CHECK(authority_epoch>0),
 approval_ref text NOT NULL CHECK(approval_ref LIKE 'FICTIVE-%'));
CREATE TABLE ag_tenant_fixture.membership(
 farm_id uuid NOT NULL REFERENCES ag_tenant_fixture.farm_registry(farm_id),
 user_id uuid NOT NULL, role text NOT NULL CHECK(role IN('admin','executant','ingenieur')),
 active boolean NOT NULL, generation bigint NOT NULL CHECK(generation>0),
 approval_ref text NOT NULL CHECK(approval_ref LIKE 'FICTIVE-%'),
 PRIMARY KEY(farm_id,user_id));
CREATE TABLE ag_tenant_fixture.membership_audit(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), farm_id uuid NOT NULL, target_user uuid NOT NULL,
 prior_role text NOT NULL, new_role text NOT NULL, prior_active boolean NOT NULL, new_active boolean NOT NULL,
 prior_generation bigint NOT NULL, new_generation bigint NOT NULL, prior_epoch bigint NOT NULL, new_epoch bigint NOT NULL,
 approval_ref text NOT NULL CHECK(approval_ref LIKE 'FICTIVE-%'), issuer_marker text NOT NULL DEFAULT 'FICTIVE-LOCAL-BROKER' CHECK(issuer_marker='FICTIVE-LOCAL-BROKER'), changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(new_generation=prior_generation+1 AND new_epoch=prior_epoch+1));
-- Fixture-only identity, NOT auth.uid/JWT/provider. Harness sets claims subject and sid.
CREATE TABLE ag_tenant_fixture.mock_session(
 sid uuid PRIMARY KEY, subject uuid NOT NULL, active boolean NOT NULL, not_after timestamptz NOT NULL);
CREATE TABLE ag_tenant_fixture.task(
 id uuid PRIMARY KEY, farm_id uuid NOT NULL REFERENCES ag_tenant_fixture.farm_registry(farm_id),
 actor uuid NOT NULL, assigned_to uuid NOT NULL CHECK(assigned_to=actor),
 command_key uuid NOT NULL CONSTRAINT task_fixture_key_unique UNIQUE,
 provisional_id uuid NOT NULL CONSTRAINT task_fixture_provisional_unique UNIQUE,
 generation bigint NOT NULL CHECK(generation>0), authority_epoch bigint NOT NULL CHECK(authority_epoch>0),
 title text NOT NULL CHECK(title ~ '^FICTIVE [A-Za-z0-9 _-]+$' AND length(title)<=80),
 description text CHECK(description IS NULL OR (description ~ '^FICTIVE [A-Za-z0-9 _-]+$' AND length(description)<=120)),
 kind text NOT NULL DEFAULT 'generale' CHECK(kind='generale'),
 priority text NOT NULL DEFAULT 'normale' CHECK(priority='normale'),
 status text NOT NULL DEFAULT 'a_faire' CHECK(status='a_faire'),
 -- creation-only slice: NO update/delete endpoint. Future task versions not qualified.
 task_state_version bigint NOT NULL DEFAULT 1 CHECK(task_state_version=1),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(farm_id,id), CHECK(id<>command_key AND id<>provisional_id AND command_key<>provisional_id));
CREATE TABLE ag_tenant_fixture.receipt(
 command_key uuid PRIMARY KEY, provisional_id uuid NOT NULL CONSTRAINT receipt_fixture_provisional_unique UNIQUE,
 result_id uuid NOT NULL CONSTRAINT receipt_fixture_result_unique UNIQUE,
 farm_id uuid NOT NULL REFERENCES ag_tenant_fixture.farm_registry(farm_id), actor uuid NOT NULL, generation bigint NOT NULL CHECK(generation>0),
 authority_epoch bigint NOT NULL CHECK(authority_epoch>0),
 operation text NOT NULL CHECK(operation='task.create.v1'),
 receipt_schema_version integer NOT NULL CHECK(receipt_schema_version=1),
 creation_state_version bigint NOT NULL CHECK(creation_state_version=1),
 canonical_body jsonb NOT NULL, body_sha256 text NOT NULL CHECK(body_sha256=encode(sha256(convert_to(canonical_body::text,'UTF8')),'hex')),
 projection jsonb NOT NULL, decided_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 -- No cascade from task. Historical receipt survival is a contract, not a delete test.
 CHECK(result_id<>command_key AND result_id<>provisional_id AND command_key<>provisional_id),
 CHECK((canonical_body->>'farm'=farm_id::text AND canonical_body->>'actor'=actor::text
 AND canonical_body->>'generation'=generation::text AND canonical_body->>'authority_epoch'=authority_epoch::text
 AND canonical_body->>'key'=command_key::text AND canonical_body->>'provisional_id'=provisional_id::text
 AND canonical_body->>'base'='ABSENT' AND canonical_body->>'operation'=operation) IS TRUE));
CREATE TABLE ag_tenant_fixture.other_ledger(id uuid PRIMARY KEY, marker text NOT NULL);
CREATE TABLE ag_tenant_fixture.legacy_shadow(id uuid PRIMARY KEY, marker text NOT NULL);
DO $$ DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['farm_registry','membership','membership_audit','mock_session','task','receipt','other_ledger','legacy_shadow'] LOOP
  EXECUTE format('ALTER TABLE ag_tenant_fixture.%I OWNER TO ag_tf_data_owner',t);
  EXECUTE format('ALTER TABLE ag_tenant_fixture.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE ag_tenant_fixture.%I FORCE ROW LEVEL SECURITY',t);
 END LOOP;
END$$;
REVOKE ALL ON ALL TABLES IN SCHEMA ag_tenant_fixture FROM PUBLIC,ag_tf_api,ag_tf_broker_api,ag_tf_anon;
GRANT SELECT(farm_id,marker,active,authority_epoch),UPDATE(farm_id) ON ag_tenant_fixture.farm_registry TO ag_tf_reader,ag_tf_writer;
GRANT SELECT(farm_id,user_id,role,active,generation),UPDATE(user_id) ON ag_tenant_fixture.membership TO ag_tf_reader,ag_tf_writer;
GRANT SELECT(sid,subject,active,not_after) ON ag_tenant_fixture.mock_session TO ag_tf_reader,ag_tf_writer;
GRANT SELECT(farm_id,active,authority_epoch,marker),UPDATE(authority_epoch) ON ag_tenant_fixture.farm_registry TO ag_tf_broker;
GRANT SELECT(farm_id,user_id,role,active,generation),UPDATE(role,active,generation) ON ag_tenant_fixture.membership TO ag_tf_broker;
GRANT INSERT(farm_id,target_user,prior_role,new_role,prior_active,new_active,prior_generation,new_generation,prior_epoch,new_epoch,approval_ref) ON ag_tenant_fixture.membership_audit TO ag_tf_broker;
GRANT SELECT(id,farm_id,actor,assigned_to,command_key,provisional_id,generation,authority_epoch,title,description,kind,priority,status,task_state_version,created_at) ON ag_tenant_fixture.task TO ag_tf_writer;
GRANT INSERT(id,farm_id,actor,assigned_to,command_key,provisional_id,generation,authority_epoch,title,description) ON ag_tenant_fixture.task TO ag_tf_writer;
GRANT SELECT(id,farm_id,actor,title,description,status,task_state_version) ON ag_tenant_fixture.task TO ag_tf_reader;
GRANT SELECT(command_key,provisional_id,result_id,farm_id,actor,generation,authority_epoch,operation,receipt_schema_version,creation_state_version,canonical_body,body_sha256,projection,decided_at) ON ag_tenant_fixture.receipt TO ag_tf_reader,ag_tf_writer;
GRANT INSERT(command_key,provisional_id,result_id,farm_id,actor,generation,authority_epoch,operation,receipt_schema_version,creation_state_version,canonical_body,body_sha256,projection) ON ag_tenant_fixture.receipt TO ag_tf_writer;
-- Scope values are reset inside RPC. They are NOT authentication; mock claims spoofable by harness.
CREATE POLICY farm_guard_read ON ag_tenant_fixture.farm_registry FOR SELECT TO ag_tf_reader,ag_tf_writer USING(farm_id=nullif(current_setting('fm.tf.farm',true),'')::uuid);
CREATE POLICY farm_guard_lock ON ag_tenant_fixture.farm_registry FOR UPDATE TO ag_tf_reader,ag_tf_writer USING(farm_id=nullif(current_setting('fm.tf.farm',true),'')::uuid) WITH CHECK(false);
CREATE POLICY farm_guard_no_write ON ag_tenant_fixture.farm_registry AS RESTRICTIVE FOR UPDATE TO ag_tf_reader,ag_tf_writer USING(true) WITH CHECK(false);
CREATE POLICY member_guard_read ON ag_tenant_fixture.membership FOR SELECT TO ag_tf_reader,ag_tf_writer USING(farm_id=nullif(current_setting('fm.tf.farm',true),'')::uuid AND user_id=nullif(current_setting('fm.tf.actor',true),'')::uuid);
CREATE POLICY member_guard_lock ON ag_tenant_fixture.membership FOR UPDATE TO ag_tf_reader,ag_tf_writer USING(farm_id=nullif(current_setting('fm.tf.farm',true),'')::uuid AND user_id=nullif(current_setting('fm.tf.actor',true),'')::uuid) WITH CHECK(false);
CREATE POLICY member_guard_no_write ON ag_tenant_fixture.membership AS RESTRICTIVE FOR UPDATE TO ag_tf_reader,ag_tf_writer USING(true) WITH CHECK(false);
CREATE POLICY session_fixture_read ON ag_tenant_fixture.mock_session FOR SELECT TO ag_tf_reader,ag_tf_writer USING(sid=nullif(current_setting('fm.tf.mock_sid',true),'')::uuid AND subject=nullif(current_setting('fm.tf.mock_sub',true),'')::uuid);
CREATE POLICY broker_farm_read ON ag_tenant_fixture.farm_registry FOR SELECT TO ag_tf_broker USING(farm_id=nullif(current_setting('fm.tf.farm',true),'')::uuid);
CREATE POLICY broker_farm_change ON ag_tenant_fixture.farm_registry FOR UPDATE TO ag_tf_broker USING(farm_id=nullif(current_setting('fm.tf.farm',true),'')::uuid) WITH CHECK(farm_id=nullif(current_setting('fm.tf.farm',true),'')::uuid);
CREATE POLICY broker_member_read ON ag_tenant_fixture.membership FOR SELECT TO ag_tf_broker USING(farm_id=nullif(current_setting('fm.tf.farm',true),'')::uuid AND user_id=nullif(current_setting('fm.tf.target',true),'')::uuid);
CREATE POLICY broker_member_change ON ag_tenant_fixture.membership FOR UPDATE TO ag_tf_broker USING(farm_id=nullif(current_setting('fm.tf.farm',true),'')::uuid AND user_id=nullif(current_setting('fm.tf.target',true),'')::uuid) WITH CHECK(farm_id=nullif(current_setting('fm.tf.farm',true),'')::uuid AND user_id=nullif(current_setting('fm.tf.target',true),'')::uuid);
CREATE POLICY broker_audit_add ON ag_tenant_fixture.membership_audit FOR INSERT TO ag_tf_broker WITH CHECK(farm_id=nullif(current_setting('fm.tf.farm',true),'')::uuid AND target_user=nullif(current_setting('fm.tf.target',true),'')::uuid);
CREATE POLICY task_read ON ag_tenant_fixture.task FOR SELECT TO ag_tf_reader,ag_tf_writer USING(farm_id=nullif(current_setting('fm.tf.farm',true),'')::uuid AND actor=nullif(current_setting('fm.tf.actor',true),'')::uuid AND id=nullif(current_setting('fm.tf.result',true),'')::uuid);
CREATE POLICY task_add ON ag_tenant_fixture.task FOR INSERT TO ag_tf_writer WITH CHECK(farm_id=nullif(current_setting('fm.tf.farm',true),'')::uuid AND actor=nullif(current_setting('fm.tf.actor',true),'')::uuid AND id=nullif(current_setting('fm.tf.result',true),'')::uuid AND command_key=nullif(current_setting('fm.tf.key',true),'')::uuid AND provisional_id=nullif(current_setting('fm.tf.provisional',true),'')::uuid AND generation=nullif(current_setting('fm.tf.generation',true),'')::bigint AND authority_epoch=nullif(current_setting('fm.tf.epoch',true),'')::bigint);
CREATE POLICY receipt_read ON ag_tenant_fixture.receipt FOR SELECT TO ag_tf_reader,ag_tf_writer USING(farm_id=nullif(current_setting('fm.tf.farm',true),'')::uuid AND actor=nullif(current_setting('fm.tf.actor',true),'')::uuid AND command_key=nullif(current_setting('fm.tf.key',true),'')::uuid);
CREATE POLICY receipt_add ON ag_tenant_fixture.receipt FOR INSERT TO ag_tf_writer WITH CHECK(farm_id=nullif(current_setting('fm.tf.farm',true),'')::uuid AND actor=nullif(current_setting('fm.tf.actor',true),'')::uuid AND command_key=nullif(current_setting('fm.tf.key',true),'')::uuid AND provisional_id=nullif(current_setting('fm.tf.provisional',true),'')::uuid AND result_id=nullif(current_setting('fm.tf.result',true),'')::uuid AND generation=nullif(current_setting('fm.tf.generation',true),'')::bigint AND authority_epoch=nullif(current_setting('fm.tf.epoch',true),'')::bigint);
-- Invoker helpers: no direct role API access.
CREATE FUNCTION ag_tenant_fixture.require_gate() RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 IF current_database()<>'ag_tenant_fictive_review' OR inet_server_addr() IS DISTINCT FROM inet '127.0.0.1'
 OR current_setting('fm.tenant_fixture_enable',true) IS DISTINCT FROM '1'
 OR current_setting('transaction_isolation')<>'read committed' OR current_setting('transaction_read_only')<>'off'
 THEN RAISE insufficient_privilege USING MESSAGE='fixture request denied'; END IF;
END$$;
CREATE FUNCTION ag_tenant_fixture.mock_actor() RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER VOLATILE SET search_path=pg_catalog AS $$
DECLARE a uuid;
BEGIN
 SELECT subject INTO a FROM ag_tenant_fixture.mock_session WHERE sid=nullif(current_setting('fm.tf.mock_sid',true),'')::uuid AND subject=nullif(current_setting('fm.tf.mock_sub',true),'')::uuid AND active AND not_after>clock_timestamp();
 IF a IS NULL THEN RAISE insufficient_privilege USING MESSAGE='fixture request denied'; END IF; RETURN a;
EXCEPTION WHEN invalid_text_representation THEN RAISE insufficient_privilege USING MESSAGE='fixture request denied';
END$$;
CREATE FUNCTION ag_tenant_fixture.reset_scope(p_actor uuid,p_farm uuid,p_generation bigint,p_epoch bigint,p_key uuid,p_provisional uuid,p_result uuid) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM set_config('fm.tf.actor',coalesce(p_actor::text,''),true);
 PERFORM set_config('fm.tf.farm',coalesce(p_farm::text,''),true);
 PERFORM set_config('fm.tf.generation',coalesce(p_generation::text,''),true);
 PERFORM set_config('fm.tf.epoch',coalesce(p_epoch::text,''),true);
 PERFORM set_config('fm.tf.key',coalesce(p_key::text,''),true);
 PERFORM set_config('fm.tf.provisional',coalesce(p_provisional::text,''),true);
 PERFORM set_config('fm.tf.result',coalesce(p_result::text,''),true);
 PERFORM set_config('fm.tf.target','',true);
END$$;
CREATE FUNCTION ag_tenant_fixture.lock_authority(p_actor uuid,p_farm uuid,p_generation bigint,p_epoch bigint,p_write boolean) RETURNS void LANGUAGE plpgsql SECURITY INVOKER VOLATILE SET search_path=pg_catalog AS $$
DECLARE f record; m record;
BEGIN
 IF p_actor IS NULL OR p_farm IS NULL OR p_generation IS NULL OR p_epoch IS NULL THEN RAISE insufficient_privilege USING MESSAGE='fixture request denied'; END IF;
 -- Writer serializes by farm before membership, reader shares; broker same farm->membership order.
 IF p_write THEN
  SELECT farm_id,marker,active,authority_epoch INTO f FROM ag_tenant_fixture.farm_registry WHERE farm_id=p_farm FOR UPDATE;
 ELSE
  SELECT farm_id,marker,active,authority_epoch INTO f FROM ag_tenant_fixture.farm_registry WHERE farm_id=p_farm FOR SHARE;
 END IF;
 IF NOT FOUND THEN RAISE insufficient_privilege USING MESSAGE='fixture request denied'; END IF;
 SELECT farm_id,user_id,role,active,generation INTO m FROM ag_tenant_fixture.membership WHERE farm_id=p_farm AND user_id=p_actor FOR SHARE;
 IF NOT FOUND OR f.marker<>'FICTIVE_TEST_ONLY' OR NOT f.active OR f.authority_epoch<>p_epoch OR NOT m.active OR m.role<>'admin' OR m.generation<>p_generation OR ag_tenant_fixture.mock_actor()<>p_actor
 THEN RAISE insufficient_privilege USING MESSAGE='fixture request denied'; END IF;
END$$;
-- Deferred completeness: both rows and exact projection/body must coexist in same transaction.
CREATE FUNCTION ag_tenant_fixture.verify_pair() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE k uuid;
BEGIN
 k:=NEW.command_key;
 IF NOT EXISTS(SELECT 1 FROM ag_tenant_fixture.task t JOIN ag_tenant_fixture.receipt r ON r.command_key=t.command_key
 WHERE t.command_key=k AND t.id=r.result_id AND t.provisional_id=r.provisional_id AND t.farm_id=r.farm_id AND t.actor=r.actor
 AND t.generation=r.generation AND t.authority_epoch=r.authority_epoch AND t.task_state_version=r.creation_state_version
 AND r.canonical_body->>'title'=t.title AND r.canonical_body->'description'=coalesce(to_jsonb(t.description),'null'::jsonb)
 AND r.projection=jsonb_build_object('id',t.id,'farm_id',t.farm_id,'title',t.title,'description',t.description,'status',t.status,'task_state_version',t.task_state_version))
 THEN RAISE EXCEPTION 'fixture pair incomplete'; END IF;
 RETURN NULL;
END$$;
CREATE CONSTRAINT TRIGGER fixture_task_complete AFTER INSERT ON ag_tenant_fixture.task DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ag_tenant_fixture.verify_pair();
CREATE CONSTRAINT TRIGGER fixture_receipt_complete AFTER INSERT ON ag_tenant_fixture.receipt DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ag_tenant_fixture.verify_pair();
CREATE FUNCTION ag_tenant_fixture_api.create_task(p_farm uuid,p_generation bigint,p_epoch bigint,p_key uuid,p_provisional uuid,p_body jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER VOLATILE SET search_path=pg_catalog AS $$
DECLARE a uuid; calculated jsonb; h text; r record; result uuid; projection jsonb; replayed boolean:=false; problem text;
BEGIN
 PERFORM ag_tenant_fixture.require_gate();
 a:=ag_tenant_fixture.mock_actor();
 PERFORM ag_tenant_fixture.reset_scope(a,p_farm,p_generation,p_epoch,p_key,p_provisional,NULL);
 PERFORM ag_tenant_fixture.lock_authority(a,p_farm,p_generation,p_epoch,true);
 IF p_key IS NULL OR p_provisional IS NULL OR p_key=p_provisional OR p_body IS NULL OR jsonb_typeof(p_body)<>'object'
 OR NOT(p_body ?& ARRAY['title','description']) OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_body) k WHERE k NOT IN('title','description'))
 OR jsonb_typeof(p_body->'title') IS DISTINCT FROM 'string' OR p_body->>'title' !~ '^FICTIVE [A-Za-z0-9 _-]+$' OR length(p_body->>'title')>80
 OR (p_body->'description'<>'null'::jsonb AND (jsonb_typeof(p_body->'description') IS DISTINCT FROM 'string' OR p_body->>'description' !~ '^FICTIVE [A-Za-z0-9 _-]+$' OR length(p_body->>'description')>120))
 THEN RAISE EXCEPTION 'invalid synthetic task'; END IF;
 calculated:=jsonb_build_object('namespace','FICTIVE_LOCAL_17','canonical_version','pg17_fixed_jsonb_v1','operation','task.create.v1','actor',a,'farm',p_farm,'generation',p_generation,'authority_epoch',p_epoch,'key',p_key,'provisional_id',p_provisional,'base','ABSENT','title',p_body->'title','description',p_body->'description','assigned_to',a,'kind','generale','priority','normale','status','a_faire','due_date',NULL,'parcel_id',NULL,'linked_alert_id',NULL,'recurrence',NULL);
 h:=encode(sha256(convert_to(calculated::text,'UTF8')),'hex');
 SELECT rec.command_key,rec.provisional_id,rec.result_id,rec.farm_id,rec.actor,rec.generation,rec.authority_epoch,rec.operation,rec.receipt_schema_version,rec.creation_state_version,rec.canonical_body,rec.body_sha256,rec.projection INTO r FROM ag_tenant_fixture.receipt rec WHERE rec.command_key=p_key;
 IF FOUND THEN
  IF r.canonical_body IS DISTINCT FROM calculated OR r.body_sha256 IS DISTINCT FROM h OR r.generation<>p_generation OR r.authority_epoch<>p_epoch THEN RAISE insufficient_privilege USING MESSAGE='fixture request denied'; END IF;
  result:=r.result_id; replayed:=true;
  PERFORM set_config('fm.tf.result',result::text,true);
 ELSE
  result:=gen_random_uuid();
  PERFORM set_config('fm.tf.result',result::text,true);
  BEGIN
   INSERT INTO ag_tenant_fixture.task(id,farm_id,actor,assigned_to,command_key,provisional_id,generation,authority_epoch,title,description)
   VALUES(result,p_farm,a,a,p_key,p_provisional,p_generation,p_epoch,p_body->>'title',p_body->>'description');
   IF current_setting('fm.tf.inject_abort',true)='after_task' THEN RAISE EXCEPTION 'fixture cutpoint after task'; END IF;
   SELECT jsonb_build_object('id',t.id,'farm_id',t.farm_id,'title',t.title,'description',t.description,'status',t.status,'task_state_version',t.task_state_version) INTO projection FROM ag_tenant_fixture.task t WHERE t.id=result;
   IF projection IS NULL THEN RAISE EXCEPTION 'fixture readback mismatch'; END IF;
   INSERT INTO ag_tenant_fixture.receipt(command_key,provisional_id,result_id,farm_id,actor,generation,authority_epoch,operation,receipt_schema_version,creation_state_version,canonical_body,body_sha256,projection)
   VALUES(p_key,p_provisional,result,p_farm,a,p_generation,p_epoch,'task.create.v1',1,1,calculated,h,projection);
   IF current_setting('fm.tf.inject_abort',true)='after_receipt' THEN RAISE EXCEPTION 'fixture cutpoint after receipt'; END IF;
   SET CONSTRAINTS ag_tenant_fixture.fixture_task_complete,ag_tenant_fixture.fixture_receipt_complete IMMEDIATE;
  EXCEPTION WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS problem=CONSTRAINT_NAME;
    IF problem IN('task_fixture_key_unique','task_fixture_provisional_unique','receipt_pkey','receipt_fixture_provisional_unique','receipt_fixture_result_unique')
    THEN RAISE insufficient_privilege USING MESSAGE='fixture request denied'; ELSE RAISE; END IF;
  END;
 END IF;
 SELECT rec.command_key,rec.provisional_id,rec.result_id,rec.farm_id,rec.actor,rec.generation,rec.authority_epoch,rec.operation,rec.receipt_schema_version,rec.creation_state_version,rec.canonical_body,rec.body_sha256,rec.projection INTO r FROM ag_tenant_fixture.receipt rec WHERE rec.command_key=p_key AND rec.result_id=result;
 IF NOT FOUND OR r.canonical_body IS DISTINCT FROM calculated OR r.body_sha256 IS DISTINCT FROM h THEN RAISE EXCEPTION 'fixture readback mismatch'; END IF;
 IF NOT EXISTS(SELECT 1 FROM ag_tenant_fixture.task t WHERE t.id=result AND jsonb_build_object('id',t.id,'farm_id',t.farm_id,'title',t.title,'description',t.description,'status',t.status,'task_state_version',t.task_state_version)=r.projection)
 THEN RAISE EXCEPTION 'fixture readback mismatch'; END IF;
 IF current_setting('fm.tf.inject_abort',true)='after_readback' THEN RAISE EXCEPTION 'fixture cutpoint after readback'; END IF;
 PERFORM ag_tenant_fixture.lock_authority(a,p_farm,p_generation,p_epoch,true);
 RETURN jsonb_build_object('command_key',r.command_key,'provisional_id',r.provisional_id,'result_id',r.result_id,'body_sha256',r.body_sha256,'receipt_schema_version',r.receipt_schema_version,'creation_state_version',r.creation_state_version,'projection',r.projection,'replayed',replayed,'fictive',true);
END$$;
CREATE FUNCTION ag_tenant_fixture_api.read_task(p_farm uuid,p_generation bigint,p_epoch bigint,p_result uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER VOLATILE SET search_path=pg_catalog AS $$
DECLARE a uuid; out_json jsonb;
BEGIN
 PERFORM ag_tenant_fixture.require_gate(); a:=ag_tenant_fixture.mock_actor();
 PERFORM ag_tenant_fixture.reset_scope(a,p_farm,p_generation,p_epoch,NULL,NULL,p_result);
 PERFORM ag_tenant_fixture.lock_authority(a,p_farm,p_generation,p_epoch,false);
 SELECT jsonb_build_object('id',t.id,'farm_id',t.farm_id,'title',t.title,'description',t.description,'status',t.status,'task_state_version',t.task_state_version) INTO out_json FROM ag_tenant_fixture.task t WHERE t.id=p_result;
 IF out_json IS NULL THEN RAISE insufficient_privilege USING MESSAGE='fixture request denied'; END IF;
 PERFORM ag_tenant_fixture.lock_authority(a,p_farm,p_generation,p_epoch,false);
 RETURN out_json;
END$$;
CREATE FUNCTION ag_tenant_fixture_api.read_receipt(p_farm uuid,p_generation bigint,p_epoch bigint,p_key uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER VOLATILE SET search_path=pg_catalog AS $$
DECLARE a uuid; out_json jsonb;
BEGIN
 PERFORM ag_tenant_fixture.require_gate(); a:=ag_tenant_fixture.mock_actor();
 PERFORM ag_tenant_fixture.reset_scope(a,p_farm,p_generation,p_epoch,p_key,NULL,NULL);
 PERFORM ag_tenant_fixture.lock_authority(a,p_farm,p_generation,p_epoch,false);
 SELECT jsonb_build_object('command_key',r.command_key,'provisional_id',r.provisional_id,'result_id',r.result_id,'body_sha256',r.body_sha256,'receipt_schema_version',r.receipt_schema_version,'creation_state_version',r.creation_state_version,'projection',r.projection,'fictive',true) INTO out_json FROM ag_tenant_fixture.receipt r WHERE r.command_key=p_key AND r.generation=p_generation AND r.authority_epoch=p_epoch;
 IF out_json IS NULL THEN RAISE insufficient_privilege USING MESSAGE='fixture request denied'; END IF;
 PERFORM ag_tenant_fixture.lock_authority(a,p_farm,p_generation,p_epoch,false);
 RETURN out_json;
END$$;
-- Separate synthetic broker API, never a general admin operation, no actual grant provisioning.
CREATE FUNCTION ag_tenant_fixture_api.change_member(p_farm uuid,p_target uuid,p_role text,p_active boolean,p_approval text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER VOLATILE SET search_path=pg_catalog AS $$
DECLARE f record;m record;
BEGIN
 PERFORM ag_tenant_fixture.require_gate();
 IF current_setting('fm.tenant_broker_enable',true) IS DISTINCT FROM '1' OR p_farm IS NULL OR p_target IS NULL OR p_role IS NULL OR p_role NOT IN('admin','executant','ingenieur') OR p_active IS NULL OR p_approval IS NULL OR p_approval !~ '^FICTIVE-[A-Z0-9-]+$'
 THEN RAISE insufficient_privilege USING MESSAGE='fixture request denied'; END IF;
 PERFORM ag_tenant_fixture.reset_scope(NULL,p_farm,NULL,NULL,NULL,NULL,NULL); PERFORM set_config('fm.tf.target',p_target::text,true);
 SELECT farm_id,marker,active,authority_epoch INTO f FROM ag_tenant_fixture.farm_registry WHERE farm_id=p_farm FOR UPDATE;
 IF NOT FOUND OR f.marker<>'FICTIVE_TEST_ONLY' OR NOT f.active THEN RAISE insufficient_privilege USING MESSAGE='fixture request denied'; END IF;
 SELECT farm_id,user_id,role,active,generation INTO m FROM ag_tenant_fixture.membership WHERE farm_id=p_farm AND user_id=p_target FOR UPDATE;
 IF NOT FOUND OR (m.role=p_role AND m.active=p_active) THEN RAISE insufficient_privilege USING MESSAGE='fixture request denied'; END IF;
 UPDATE ag_tenant_fixture.farm_registry SET authority_epoch=f.authority_epoch+1 WHERE farm_id=p_farm;
 UPDATE ag_tenant_fixture.membership SET role=p_role,active=p_active,generation=m.generation+1 WHERE farm_id=p_farm AND user_id=p_target;
 INSERT INTO ag_tenant_fixture.membership_audit(farm_id,target_user,prior_role,new_role,prior_active,new_active,prior_generation,new_generation,prior_epoch,new_epoch,approval_ref)
 VALUES(p_farm,p_target,m.role,p_role,m.active,p_active,m.generation,m.generation+1,f.authority_epoch,f.authority_epoch+1,p_approval);
 RETURN jsonb_build_object('fictive',true,'generation',m.generation+1,'authority_epoch',f.authority_epoch+1);
END$$;
-- Exact function ownership, revoke before transfer, no grant option. All invoker helpers owned by data owner.
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA ag_tenant_fixture,ag_tenant_fixture_api FROM PUBLIC,ag_tf_api,ag_tf_broker_api,ag_tf_anon;
GRANT EXECUTE ON FUNCTION ag_tenant_fixture.require_gate(),ag_tenant_fixture.reset_scope(uuid,uuid,bigint,bigint,uuid,uuid,uuid) TO ag_tf_reader,ag_tf_writer,ag_tf_broker;
GRANT EXECUTE ON FUNCTION ag_tenant_fixture.mock_actor(),ag_tenant_fixture.lock_authority(uuid,uuid,bigint,bigint,boolean) TO ag_tf_reader,ag_tf_writer;
GRANT EXECUTE ON FUNCTION ag_tenant_fixture.verify_pair() TO ag_tf_writer;
ALTER FUNCTION ag_tenant_fixture.require_gate() OWNER TO ag_tf_data_owner;
ALTER FUNCTION ag_tenant_fixture.reset_scope(uuid,uuid,bigint,bigint,uuid,uuid,uuid) OWNER TO ag_tf_data_owner;
ALTER FUNCTION ag_tenant_fixture.mock_actor() OWNER TO ag_tf_data_owner;
ALTER FUNCTION ag_tenant_fixture.lock_authority(uuid,uuid,bigint,bigint,boolean) OWNER TO ag_tf_data_owner;
ALTER FUNCTION ag_tenant_fixture.verify_pair() OWNER TO ag_tf_data_owner;
GRANT EXECUTE ON FUNCTION ag_tenant_fixture_api.create_task(uuid,bigint,bigint,uuid,uuid,jsonb),ag_tenant_fixture_api.read_task(uuid,bigint,bigint,uuid),ag_tenant_fixture_api.read_receipt(uuid,bigint,bigint,uuid) TO ag_tf_api;
GRANT EXECUTE ON FUNCTION ag_tenant_fixture_api.change_member(uuid,uuid,text,boolean,text) TO ag_tf_broker_api;
ALTER FUNCTION ag_tenant_fixture_api.create_task(uuid,bigint,bigint,uuid,uuid,jsonb) OWNER TO ag_tf_writer;
ALTER FUNCTION ag_tenant_fixture_api.read_task(uuid,bigint,bigint,uuid) OWNER TO ag_tf_reader;
ALTER FUNCTION ag_tenant_fixture_api.read_receipt(uuid,bigint,bigint,uuid) OWNER TO ag_tf_reader;
ALTER FUNCTION ag_tenant_fixture_api.change_member(uuid,uuid,text,boolean,text) OWNER TO ag_tf_broker;
COMMIT;
