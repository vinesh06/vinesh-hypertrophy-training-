/*
  VINESH HYPERTROPHY — READ-ONLY HISTORICAL TRAINING PREFLIGHT

  Reviews the 0010 rebuilt-training foundation and the unapplied 0011/0012
  proposals with catalog/metadata SELECTs only. It does not read application
  rows, prove migration history, or change state.
*/

-- 1. Server compatibility and required extension.
select
  'server_version' as check_name,
  case
    when max(setting) filter (where name = 'server_version_num') is null
      then 'NOT_VISIBLE_OR_UNVERIFIABLE'
    when max(setting) filter (where name = 'server_version_num')::integer >= 140000
      then 'PRESENT'
    else 'MISMATCH'
  end as status,
  'server_version=' || coalesce(max(setting) filter (where name = 'server_version'), 'unavailable')
    || '; server_version_num=' || coalesce(max(setting) filter (where name = 'server_version_num'), 'unavailable')
    || '; proposals require PostgreSQL 14+.' as details
from pg_catalog.pg_settings
where name in ('server_version', 'server_version_num');

select
  'extension:pgcrypto' as check_name,
  case when exists (select 1 from pg_catalog.pg_extension where extname = 'pgcrypto')
    then 'PRESENT' else 'ABSENT' end as status,
  coalesce((select 'version=' || extversion from pg_catalog.pg_extension where extname = 'pgcrypto'),
    'pgcrypto is not installed') as details;

-- 2. Ledger-relation footprint only. This intentionally does not read ledger
-- rows, so it cannot prove whether a proposal was applied.
with expected(schema_name, relation_name) as (
  values ('supabase_migrations', 'schema_migrations'), ('supabase_migrations', 'migrations')
)
select
  'migration_ledger_relation:' || e.schema_name || '.' || e.relation_name as check_name,
  case when rel.oid is not null then 'PRESENT'
       when ns.oid is not null then 'ABSENT'
       else 'NOT_VISIBLE_OR_UNVERIFIABLE' end as status,
  case when rel.oid is not null then 'Relation exists; contents intentionally not queried.'
       when ns.oid is not null then 'Schema visible; candidate relation absent.'
       else 'Schema absent or not visible.' end as details
from expected e
left join pg_catalog.pg_namespace ns on ns.nspname = e.schema_name
left join pg_catalog.pg_class rel on rel.relnamespace = ns.oid
  and rel.relname = e.relation_name and rel.relkind in ('r', 'p', 'v', 'm');

-- 3. Expected rebuilt tables. A same-named view or other relation is MISMATCH.
with expected(table_name, source_file) as (
  values
    ('exercise_library', '0010'), ('exercise_library_muscles', '0010'),
    ('training_programs', '0010'), ('training_program_slots', '0010'),
    ('training_slot_exercises', '0010'), ('training_sessions', '0010'),
    ('training_session_exercises', '0010'), ('training_set_logs', '0010'),
    ('training_session_exercise_substitutions', '0011 proposal'),
    ('training_slot_exercise_preferences', '0011 proposal')
)
select
  'table:public.' || e.table_name as check_name,
  case when table_rel.oid is not null then 'PRESENT'
       when any_rel.oid is not null then 'MISMATCH'
       when public_ns.oid is not null then 'ABSENT'
       else 'NOT_VISIBLE_OR_UNVERIFIABLE' end as status,
  e.source_file || '; expected=table; actual_relkind=' || coalesce(any_rel.relkind::text, 'none') as details
from expected e
left join pg_catalog.pg_namespace public_ns on public_ns.nspname = 'public'
left join pg_catalog.pg_class any_rel on any_rel.relnamespace = public_ns.oid and any_rel.relname = e.table_name
left join pg_catalog.pg_class table_rel on table_rel.oid = any_rel.oid and table_rel.relkind in ('r', 'p')
order by e.source_file, e.table_name;

-- 4. Source-derived expected columns: 0010 foundation plus additive 0011/0012.
with expected(table_name, column_name, expected_type, expected_not_null, source_file) as (
  values
    ('exercise_library','id','uuid',true,'0010'),('exercise_library','slug','text',true,'0010'),('exercise_library','display_name','text',true,'0010'),('exercise_library','description','text',false,'0010'),('exercise_library','equipment','text[]',true,'0010'),('exercise_library','movement_pattern','text',true,'0010'),('exercise_library','exercise_type','text',true,'0010'),('exercise_library','laterality','text',true,'0010'),('exercise_library','logging_unit','text',true,'0010'),('exercise_library','default_sets','smallint',true,'0010'),('exercise_library','default_rep_min','smallint',true,'0010'),('exercise_library','default_rep_max','smallint',true,'0010'),('exercise_library','default_rir','numeric(3,1)',true,'0010'),('exercise_library','default_rest_seconds','smallint',true,'0010'),('exercise_library','progression_method','text',true,'0010'),('exercise_library','created_at','timestamp with time zone',true,'0010'),
    ('exercise_library_muscles','exercise_id','uuid',true,'0010'),('exercise_library_muscles','muscle_name','text',true,'0010'),('exercise_library_muscles','contribution','text',true,'0010'),('exercise_library_muscles','volume_credit','numeric(3,2)',true,'0010'),
    ('training_programs','id','uuid',true,'0010'),('training_programs','user_id','uuid',true,'0010'),('training_programs','name','text',true,'0010'),('training_programs','start_date','date',true,'0010'),('training_programs','is_active','boolean',true,'0010'),('training_programs','created_at','timestamp with time zone',true,'0010'),('training_programs','updated_at','timestamp with time zone',true,'0010'),
    ('training_program_slots','id','uuid',true,'0010'),('training_program_slots','program_id','uuid',true,'0010'),('training_program_slots','weekday','smallint',true,'0010'),('training_program_slots','name','text',true,'0010'),('training_program_slots','training_intent','text',true,'0010'),('training_program_slots','order_index','smallint',true,'0010'),('training_program_slots','created_at','timestamp with time zone',true,'0010'),('training_program_slots','updated_at','timestamp with time zone',true,'0010'),
    ('training_slot_exercises','id','uuid',true,'0010'),('training_slot_exercises','training_slot_id','uuid',true,'0010'),('training_slot_exercises','role_key','text',true,'0010'),('training_slot_exercises','exercise_id','uuid',true,'0010'),('training_slot_exercises','is_default','boolean',true,'0010'),('training_slot_exercises','order_index','smallint',true,'0010'),('training_slot_exercises','target_sets','smallint',true,'0010'),('training_slot_exercises','rep_min','smallint',true,'0010'),('training_slot_exercises','rep_max','smallint',true,'0010'),('training_slot_exercises','rir_target','numeric(3,1)',true,'0010'),('training_slot_exercises','rest_seconds','smallint',true,'0010'),('training_slot_exercises','progression_increment_kg','numeric(6,2)',false,'0010'),('training_slot_exercises','created_at','timestamp with time zone',true,'0010'),('training_slot_exercises','updated_at','timestamp with time zone',true,'0010'),
    ('training_sessions','id','uuid',true,'0010'),('training_sessions','user_id','uuid',true,'0010'),('training_sessions','training_slot_id','uuid',true,'0010'),('training_sessions','scheduled_for','date',true,'0010'),('training_sessions','started_at','timestamp with time zone',true,'0010'),('training_sessions','completed_at','timestamp with time zone',false,'0010'),('training_sessions','notes','text',false,'0010'),('training_sessions','created_at','timestamp with time zone',true,'0010'),('training_sessions','updated_at','timestamp with time zone',true,'0010'),('training_sessions','occurred_on','date',false,'0012 proposal'),('training_sessions','entry_kind','text',false,'0012 proposal'),('training_sessions','historical_request_id','uuid',false,'0012 proposal'),('training_sessions','historical_request_fingerprint','text',false,'0012 proposal'),
    ('training_session_exercises','id','uuid',true,'0010'),('training_session_exercises','training_session_id','uuid',true,'0010'),('training_session_exercises','training_slot_exercise_id','uuid',true,'0010'),('training_session_exercises','exercise_id','uuid',true,'0010'),('training_session_exercises','exercise_name_snapshot','text',true,'0010'),('training_session_exercises','order_index','smallint',true,'0010'),('training_session_exercises','target_sets','smallint',true,'0010'),('training_session_exercises','rep_min','smallint',true,'0010'),('training_session_exercises','rep_max','smallint',true,'0010'),('training_session_exercises','rir_target','numeric(3,1)',true,'0010'),('training_session_exercises','rest_seconds','smallint',true,'0010'),('training_session_exercises','progression_increment_kg','numeric(6,2)',false,'0010'),('training_session_exercises','created_at','timestamp with time zone',true,'0010'),('training_session_exercises','updated_at','timestamp with time zone',true,'0010'),('training_session_exercises','original_training_slot_exercise_id','uuid',false,'0011 proposal'),('training_session_exercises','original_exercise_id','uuid',false,'0011 proposal'),('training_session_exercises','original_exercise_name_snapshot','text',false,'0011 proposal'),('training_session_exercises','original_target_sets','smallint',false,'0011 proposal'),('training_session_exercises','original_rep_min','smallint',false,'0011 proposal'),('training_session_exercises','original_rep_max','smallint',false,'0011 proposal'),('training_session_exercises','original_rir_target','numeric(3,1)',false,'0011 proposal'),('training_session_exercises','original_rest_seconds','smallint',false,'0011 proposal'),('training_session_exercises','original_progression_increment_kg','numeric(6,2)',false,'0011 proposal'),('training_session_exercises','selection_revision','integer',true,'0011 proposal'),
    ('training_set_logs','id','uuid',true,'0010'),('training_set_logs','training_session_exercise_id','uuid',true,'0010'),('training_set_logs','set_kind','text',true,'0010'),('training_set_logs','set_number','smallint',true,'0010'),('training_set_logs','load_kg','numeric(7,2)',false,'0010'),('training_set_logs','assistance_kg','numeric(7,2)',false,'0010'),('training_set_logs','reps','smallint',true,'0010'),('training_set_logs','rir_actual','numeric(3,1)',false,'0010'),('training_set_logs','notes','text',false,'0010'),('training_set_logs','created_at','timestamp with time zone',true,'0010'),('training_set_logs','updated_at','timestamp with time zone',true,'0010'),
    ('training_session_exercise_substitutions','id','uuid',true,'0011 proposal'),('training_session_exercise_substitutions','training_session_exercise_id','uuid',true,'0011 proposal'),('training_session_exercise_substitutions','previous_training_slot_exercise_id','uuid',true,'0011 proposal'),('training_session_exercise_substitutions','selected_training_slot_exercise_id','uuid',true,'0011 proposal'),('training_session_exercise_substitutions','reason','text',true,'0011 proposal'),('training_session_exercise_substitutions','expected_revision','integer',true,'0011 proposal'),('training_session_exercise_substitutions','request_id','uuid',true,'0011 proposal'),('training_session_exercise_substitutions','save_as_preference','boolean',true,'0011 proposal'),('training_session_exercise_substitutions','created_at','timestamp with time zone',true,'0011 proposal'),
    ('training_slot_exercise_preferences','user_id','uuid',true,'0011 proposal'),('training_slot_exercise_preferences','training_slot_id','uuid',true,'0011 proposal'),('training_slot_exercise_preferences','role_key','text',true,'0011 proposal'),('training_slot_exercise_preferences','preferred_training_slot_exercise_id','uuid',true,'0011 proposal'),('training_slot_exercise_preferences','created_at','timestamp with time zone',true,'0011 proposal'),('training_slot_exercise_preferences','updated_at','timestamp with time zone',true,'0011 proposal')
), actual as (
  select c.relname as table_name, a.attname as column_name,
    format_type(a.atttypid, a.atttypmod) as actual_type, a.attnotnull as actual_not_null
  from pg_catalog.pg_attribute a join pg_catalog.pg_class c on c.oid = a.attrelid
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p') and a.attnum > 0 and not a.attisdropped
)
select
  'column:public.' || e.table_name || '.' || e.column_name as check_name,
  case when any_rel.oid is null and public_ns.oid is null then 'NOT_VISIBLE_OR_UNVERIFIABLE'
       when any_rel.oid is null then 'ABSENT'
       when table_rel.oid is null then 'MISMATCH'
       when a.column_name is null then 'ABSENT'
       when a.actual_type = e.expected_type and a.actual_not_null = e.expected_not_null then 'PRESENT'
       else 'MISMATCH' end as status,
  e.source_file || '; expected=' || e.expected_type || ', not_null=' || e.expected_not_null
    || '; actual=' || coalesce(a.actual_type, 'n/a') || ', not_null=' || coalesce(a.actual_not_null::text, 'n/a')
    || '; relkind=' || coalesce(any_rel.relkind::text, 'none') as details
from expected e
left join pg_catalog.pg_namespace public_ns on public_ns.nspname = 'public'
left join pg_catalog.pg_class any_rel on any_rel.relnamespace = public_ns.oid and any_rel.relname = e.table_name
left join pg_catalog.pg_class table_rel on table_rel.oid = any_rel.oid and table_rel.relkind in ('r', 'p')
left join actual a on a.table_name = e.table_name and a.column_name = e.column_name
order by e.source_file, e.table_name, e.column_name;

-- 5. Explicitly named source constraints. PostgreSQL normalizes expressions;
-- inspect definitions manually against source after presence is established.
with expected(table_name, constraint_name, source_file) as (
  values ('training_set_logs','training_set_logs_one_set_per_kind','0010'),
         ('training_session_exercises','training_session_exercises_original_snapshot_shape','0011 proposal'),
         ('training_sessions','training_sessions_entry_kind_valid','0012 proposal'),
         ('training_sessions','training_sessions_historical_shape','0012 proposal')
)
select
  'constraint:public.' || e.table_name || '.' || e.constraint_name as check_name,
  case when con.oid is not null then 'PRESENT'
       when table_rel.oid is not null then 'ABSENT'
       when any_rel.oid is not null then 'MISMATCH'
       else 'NOT_VISIBLE_OR_UNVERIFIABLE' end as status,
  e.source_file || '; definition=' || coalesce(pg_get_constraintdef(con.oid, true), 'n/a') as details
from expected e
left join pg_catalog.pg_namespace n on n.nspname = 'public'
left join pg_catalog.pg_class any_rel on any_rel.relnamespace = n.oid and any_rel.relname = e.table_name
left join pg_catalog.pg_class table_rel on table_rel.oid = any_rel.oid and table_rel.relkind in ('r', 'p')
left join pg_catalog.pg_constraint con on con.conrelid = table_rel.oid and con.conname = e.constraint_name
order by e.source_file, e.table_name, e.constraint_name;

-- 6. Every explicitly named source index. Parent, uniqueness, key columns,
-- predicate, and full definition are shown for source comparison.
with expected(table_name, index_name, is_unique, source_file) as (
  values
    ('training_programs','training_programs_one_active_per_user_idx',true,'0010'),
    ('training_slot_exercises','training_slot_exercises_one_default_per_role_idx',true,'0010'),
    ('training_slot_exercises','training_slot_exercises_slot_order_idx',false,'0010'),
    ('training_sessions','training_sessions_user_completed_idx',false,'0010'),
    ('training_sessions','training_sessions_one_active_slot_idx',true,'0010'),
    ('training_session_exercises','training_session_exercises_actual_exercise_idx',false,'0010'),
    ('training_set_logs','training_set_logs_session_exercise_idx',false,'0010'),
    ('training_session_exercise_substitutions','training_session_exercise_substitutions_session_exercise_idx',false,'0011 proposal'),
    ('training_slot_exercise_preferences','training_slot_exercise_preferences_option_idx',false,'0011 proposal'),
    ('training_sessions','training_sessions_historical_request_idx',true,'0012 proposal'),
    ('training_sessions','training_sessions_user_occurred_on_idx',false,'0012 proposal')
), index_keys as (
  select i.indexrelid,
    string_agg(a.attname || case when (i.indoption[pos] & 1) = 1 then ' DESC' else '' end,
      ', ' order by pos) as key_columns
  from pg_catalog.pg_index i
  cross join lateral generate_subscripts(i.indkey, 1) as pos
  join pg_catalog.pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[pos]
  group by i.indexrelid
)
select
  'index:public.' || e.index_name as check_name,
  case when index_rel.oid is null and expected_table.oid is null then 'NOT_VISIBLE_OR_UNVERIFIABLE'
       when index_rel.oid is null then 'ABSENT'
       when idx.indrelid <> expected_table.oid then 'MISMATCH'
       when idx.indisunique <> e.is_unique then 'MISMATCH'
       else 'PRESENT' end as status,
  e.source_file || '; expected_table=' || e.table_name || '; expected_unique=' || e.is_unique
    || '; actual_table=' || coalesce(actual_table.relname, 'n/a')
    || '; actual_unique=' || coalesce(idx.indisunique::text, 'n/a')
    || '; keys=' || coalesce(keys.key_columns, 'n/a')
    || '; predicate=' || coalesce(pg_get_expr(idx.indpred, idx.indrelid), 'none')
    || '; definition=' || coalesce(pg_get_indexdef(idx.indexrelid), 'n/a') as details
from expected e
left join pg_catalog.pg_namespace n on n.nspname = 'public'
left join pg_catalog.pg_class expected_table on expected_table.relnamespace = n.oid and expected_table.relname = e.table_name and expected_table.relkind in ('r', 'p')
left join pg_catalog.pg_class index_rel on index_rel.relnamespace = n.oid and index_rel.relname = e.index_name and index_rel.relkind = 'i'
left join pg_catalog.pg_index idx on idx.indexrelid = index_rel.oid
left join pg_catalog.pg_class actual_table on actual_table.oid = idx.indrelid
left join index_keys keys on keys.indexrelid = idx.indexrelid
order by e.source_file, e.index_name;

-- 7. Explicitly named triggers. Same-named non-table relations are MISMATCH.
with expected(table_name, trigger_name, function_name, source_file) as (
  values
    ('training_programs','training_programs_updated_at','set_updated_at','0010'),
    ('training_program_slots','training_program_slots_updated_at','set_updated_at','0010'),
    ('training_slot_exercises','training_slot_exercises_updated_at','set_updated_at','0010'),
    ('training_sessions','training_sessions_updated_at','set_updated_at','0010'),
    ('training_session_exercises','training_session_exercises_updated_at','set_updated_at','0010'),
    ('training_set_logs','training_set_logs_updated_at','set_updated_at','0010'),
    ('training_session_exercises','training_session_exercise_matches_slot','validate_training_session_exercise','0010'),
    ('training_set_logs','training_set_log_matches_logging_unit','validate_training_set_log','0010'),
    ('training_slot_exercise_preferences','training_slot_exercise_preferences_updated_at','set_updated_at','0011 proposal'),
    ('training_session_exercises','a_training_session_exercise_original_snapshot','snapshot_training_session_exercise_original','0011 proposal')
)
select
  'trigger:public.' || e.table_name || '.' || e.trigger_name as check_name,
  case when t.oid is not null and fn.proname = e.function_name then 'PRESENT'
       when t.oid is not null then 'MISMATCH'
       when any_rel.oid is not null and table_rel.oid is null then 'MISMATCH'
       when table_rel.oid is not null then 'ABSENT'
       else 'NOT_VISIBLE_OR_UNVERIFIABLE' end as status,
  e.source_file || '; expected_function=' || e.function_name || '; actual_function=' || coalesce(fn.proname, 'n/a')
    || '; definition=' || coalesce(pg_get_triggerdef(t.oid, true), 'n/a') as details
from expected e
left join pg_catalog.pg_namespace n on n.nspname = 'public'
left join pg_catalog.pg_class any_rel on any_rel.relnamespace = n.oid and any_rel.relname = e.table_name
left join pg_catalog.pg_class table_rel on table_rel.oid = any_rel.oid and table_rel.relkind in ('r', 'p')
left join pg_catalog.pg_trigger t on t.tgrelid = table_rel.oid and t.tgname = e.trigger_name and not t.tgisinternal
left join pg_catalog.pg_proc fn on fn.oid = t.tgfoid
order by e.source_file, e.table_name, e.trigger_name;

-- 8. RLS policy metadata. Expressions are returned for manual source comparison.
with expected(table_name, policy_name, expected_command, source_file) as (
  values
    ('exercise_library','exercise library readable','r','0010'),
    ('exercise_library_muscles','exercise library muscles readable','r','0010'),
    ('training_programs','training programs owned','*','0010'),
    ('training_program_slots','training slots owned','*','0010'),
    ('training_slot_exercises','training slot exercises owned','*','0010'),
    ('training_sessions','training sessions owned','*','0010'),
    ('training_session_exercises','training session exercises owned','*','0010'),
    ('training_set_logs','training set logs owned','*','0010'),
    ('training_session_exercise_substitutions','training substitution events owned','r','0011 proposal'),
    ('training_slot_exercise_preferences','training alternative preferences owned','r','0011 proposal')
)
select
  'policy:public.' || e.table_name || '.' || e.policy_name as check_name,
  case when p.oid is not null and p.polcmd = e.expected_command and table_rel.relrowsecurity then 'PRESENT'
       when p.oid is not null then 'MISMATCH'
       when any_rel.oid is not null and table_rel.oid is null then 'MISMATCH'
       when table_rel.oid is not null then 'ABSENT'
       else 'NOT_VISIBLE_OR_UNVERIFIABLE' end as status,
  e.source_file || '; rls_enabled=' || coalesce(table_rel.relrowsecurity::text, 'n/a')
    || '; expected_command=' || e.expected_command || '; actual_command=' || coalesce(p.polcmd::text, 'n/a')
    || '; roles=' || coalesce((select string_agg(r.rolname, ', ' order by r.rolname) from pg_catalog.pg_roles r where r.oid = any(p.polroles)), 'PUBLIC or none')
    || '; using=' || coalesce(pg_get_expr(p.polqual, p.polrelid), 'none')
    || '; with_check=' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), 'none') as details
from expected e
left join pg_catalog.pg_namespace n on n.nspname = 'public'
left join pg_catalog.pg_class any_rel on any_rel.relnamespace = n.oid and any_rel.relname = e.table_name
left join pg_catalog.pg_class table_rel on table_rel.oid = any_rel.oid and table_rel.relkind in ('r', 'p')
left join pg_catalog.pg_policy p on p.polrelid = table_rel.oid and p.polname = e.policy_name
order by e.source_file, e.table_name, e.policy_name;

-- 9. Function identity/security. OID-vector matching is independent of
-- rendered argument names; to_regprocedure provides resolver evidence.
with expected(fn_name, arg_types, source_file, intended_use) as (
  values
    ('set_updated_at',array[]::text[],'pre-0010 dependency','trigger helper'),
    ('validate_training_session_exercise',array[]::text[],'0010','trigger helper'),
    ('validate_training_set_log',array[]::text[],'0010','trigger helper'),
    ('create_initial_mens_physique_program',array[]::text[],'0010','authenticated RPC'),
    ('start_or_resume_training_session',array['uuid','date']::text[],'0010 / 0011 replacement','authenticated RPC'),
    ('select_training_session_alternative',array['uuid','uuid']::text[],'0010 / revoked by 0011','legacy RPC'),
    ('save_training_set_log',array['uuid','text','smallint','numeric','numeric','smallint','numeric','text']::text[],'0010','authenticated RPC'),
    ('delete_training_set_log',array['uuid']::text[],'0010','authenticated RPC'),
    ('complete_training_session',array['uuid']::text[],'0010','authenticated RPC'),
    ('training_exercise_history',array['uuid']::text[],'0010 / 0012 replacement','read RPC'),
    ('training_previous_performance',array['uuid']::text[],'0010','read RPC'),
    ('training_personal_records',array[]::text[],'0010','read RPC'),
    ('training_muscle_volume',array['date','date']::text[],'0010 / 0012 replacement','read RPC'),
    ('training_completed_sessions',array['timestamp with time zone','timestamp with time zone']::text[],'0010 / 0012 replacement','read RPC'),
    ('snapshot_training_session_exercise_original',array[]::text[],'0011 proposal','trigger helper'),
    ('confirm_training_session_substitution',array['uuid','uuid','text','integer','uuid','boolean']::text[],'0011 proposal','authenticated RPC'),
    ('clear_training_slot_exercise_preference',array['uuid','text']::text[],'0011 proposal','authenticated RPC'),
    ('record_completed_training_session',array['uuid','date','uuid','jsonb']::text[],'0012 proposal','authenticated RPC')
), resolved as (
  select e.*,
    (select coalesce(array_agg(to_regtype(u.type_name)::oid order by u.ordinality), '{}'::oid[]) from unnest(e.arg_types) with ordinality as u(type_name, ordinality)) as expected_arg_oids,
    to_regprocedure('public.' || e.fn_name || '(' || coalesce(array_to_string(e.arg_types, ','), '') || ')')::oid as resolver_oid
  from expected e
), matched as (
  select r.*, p.oid as catalog_oid from resolved r
  left join pg_catalog.pg_namespace n on n.nspname = 'public'
  left join pg_catalog.pg_proc p on p.pronamespace = n.oid and p.proname = r.fn_name
    and p.proargtypes::text = coalesce(array_to_string(r.expected_arg_oids, ' '), '')
), roles(role_name) as (values ('anon'),('authenticated'),('service_role')),
role_oids as (select r.role_name, pr.oid from roles r left join pg_catalog.pg_roles pr on pr.rolname = r.role_name)
select
  'function:public.' || m.fn_name || '(' || array_to_string(m.arg_types, ', ') || ')' as check_name,
  case when m.catalog_oid is not null and m.resolver_oid = m.catalog_oid then 'PRESENT'
       when m.catalog_oid is not null and m.resolver_oid is null then 'NOT_VISIBLE_OR_UNVERIFIABLE'
       when m.catalog_oid is not null then 'MISMATCH'
       else 'ABSENT' end as status,
  m.source_file || '; intended_use=' || m.intended_use || '; owner=' || coalesce(owner_role.rolname, 'n/a')
    || '; security_definer=' || coalesce(p.prosecdef::text, 'n/a')
    || '; search_path=' || coalesce((select cfg from unnest(p.proconfig) cfg where cfg like 'search_path=%' limit 1), 'not configured')
    || '; direct_acl=' || coalesce(p.proacl::text, 'NULL (default ACL applies)')
    || '; effective_execute=' || coalesce((select string_agg(ro.role_name || '=' || case when ro.oid is null then 'ROLE_ABSENT' else has_function_privilege(ro.oid, p.oid, 'EXECUTE')::text end, ', ' order by ro.role_name) from role_oids ro), 'n/a') as details
from matched m
left join pg_catalog.pg_proc p on p.oid = m.catalog_oid
left join pg_catalog.pg_roles owner_role on owner_role.oid = p.proowner
group by m.fn_name,m.arg_types,m.source_file,m.intended_use,m.catalog_oid,m.resolver_oid,p.oid,p.prosecdef,p.proconfig,p.proacl,owner_role.rolname
order by m.source_file,m.fn_name,m.arg_types;

-- 10. Full definitions for manual comparison of security-sensitive functions.
with expected(fn_name, arg_types) as (
  values
    ('start_or_resume_training_session',array['uuid','date']::text[]),
    ('select_training_session_alternative',array['uuid','uuid']::text[]),
    ('save_training_set_log',array['uuid','text','smallint','numeric','numeric','smallint','numeric','text']::text[]),
    ('complete_training_session',array['uuid']::text[]),
    ('confirm_training_session_substitution',array['uuid','uuid','text','integer','uuid','boolean']::text[]),
    ('clear_training_slot_exercise_preference',array['uuid','text']::text[]),
    ('record_completed_training_session',array['uuid','date','uuid','jsonb']::text[])
), resolved as (
  select e.*, (select coalesce(array_agg(to_regtype(u.type_name)::oid order by u.ordinality), '{}'::oid[]) from unnest(e.arg_types) with ordinality as u(type_name, ordinality)) as expected_arg_oids from expected e
)
select
  'public.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as function_signature,
  p.prosecdef as security_definer,
  coalesce((select cfg from unnest(p.proconfig) cfg where cfg like 'search_path=%' limit 1), 'not configured') as configured_search_path,
  pg_get_functiondef(p.oid) as function_definition
from resolved e join pg_catalog.pg_namespace n on n.nspname = 'public'
join pg_catalog.pg_proc p on p.pronamespace = n.oid and p.proname = e.fn_name
  and p.proargtypes::text = coalesce(array_to_string(e.expected_arg_oids, ' '), '')
order by p.proname,pg_get_function_identity_arguments(p.oid);

-- 11. public schema security and inherited/default privileges.
with roles(role_name) as (values ('anon'),('authenticated'),('service_role')),
role_oids as (select r.role_name, pr.oid from roles r left join pg_catalog.pg_roles pr on pr.rolname = r.role_name)
select
  'schema:public' as check_name,
  case when n.oid is null then 'NOT_VISIBLE_OR_UNVERIFIABLE' else 'PRESENT' end as status,
  'direct_acl=' || coalesce(n.nspacl::text, 'NULL (default ACL applies)')
    || '; effective=' || coalesce((select string_agg(ro.role_name || ':create=' || case when ro.oid is null then 'ROLE_ABSENT' else has_schema_privilege(ro.oid,n.oid,'CREATE')::text end || ':usage=' || case when ro.oid is null then 'ROLE_ABSENT' else has_schema_privilege(ro.oid,n.oid,'USAGE')::text end, ', ' order by ro.role_name) from role_oids ro), 'n/a') as details
from (select 1) seed left join pg_catalog.pg_namespace n on n.nspname = 'public'
group by n.oid,n.nspacl;

with recursive memberships as (
  select member.rolname as member_role,parent.rolname as inherited_role,1 as depth,array[member.oid,parent.oid] as path
  from pg_catalog.pg_auth_members m join pg_catalog.pg_roles member on member.oid=m.member join pg_catalog.pg_roles parent on parent.oid=m.roleid
  where member.rolname in ('anon','authenticated','service_role')
  union all
  select x.member_role,parent.rolname,x.depth+1,x.path || parent.oid
  from memberships x join pg_catalog.pg_roles previous_parent on previous_parent.rolname=x.inherited_role
  join pg_catalog.pg_auth_members m on m.member=previous_parent.oid join pg_catalog.pg_roles parent on parent.oid=m.roleid
  where not parent.oid = any(x.path)
)
select member_role,inherited_role,depth from memberships order by member_role,depth,inherited_role;

select
  coalesce(owner_role.rolname,'PUBLIC') as default_acl_owner,
  coalesce(namespace_name.nspname,'(all schemas)') as target_schema,
  d.defaclobjtype as object_type,
  coalesce(grantee.rolname,'PUBLIC') as grantee,
  acl.privilege_type,
  acl.is_grantable
from pg_catalog.pg_default_acl d
left join pg_catalog.pg_roles owner_role on owner_role.oid=d.defaclrole
left join pg_catalog.pg_namespace namespace_name on namespace_name.oid=d.defaclnamespace
cross join lateral pg_catalog.aclexplode(d.defaclacl) acl
left join pg_catalog.pg_roles grantee on grantee.oid=acl.grantee
where d.defaclobjtype in ('f','r') and (d.defaclnamespace=0 or namespace_name.nspname='public')
order by target_schema,object_type,default_acl_owner,grantee,acl.privilege_type;

-- 12. Effective table privileges and RLS state. Missing schema/table/relation
-- kinds are distinguished explicitly.
with expected(table_name) as (
  values ('exercise_library'),('exercise_library_muscles'),('training_programs'),('training_program_slots'),('training_slot_exercises'),('training_sessions'),('training_session_exercises'),('training_set_logs'),('training_session_exercise_substitutions'),('training_slot_exercise_preferences')
), roles(role_name) as (values ('anon'),('authenticated'),('service_role')),
role_oids as (select r.role_name,pr.oid from roles r left join pg_catalog.pg_roles pr on pr.rolname=r.role_name)
select
  'table:public.' || e.table_name as check_name,
  case when public_ns.oid is null then 'NOT_VISIBLE_OR_UNVERIFIABLE'
       when any_rel.oid is null then 'ABSENT'
       when table_rel.oid is null then 'MISMATCH'
       when not table_rel.relrowsecurity then 'MISMATCH'
       else 'PRESENT' end as status,
  'relkind=' || coalesce(any_rel.relkind::text,'none') || '; rls_enabled=' || coalesce(table_rel.relrowsecurity::text,'n/a') || '; force_rls=' || coalesce(table_rel.relforcerowsecurity::text,'n/a') || '; direct_acl=' || coalesce(table_rel.relacl::text,'NULL (default ACL applies)')
    || '; effective=' || coalesce((select string_agg(ro.role_name || ':select=' || case when ro.oid is null then 'ROLE_ABSENT' else has_table_privilege(ro.oid,table_rel.oid,'SELECT')::text end || ':insert=' || case when ro.oid is null then 'ROLE_ABSENT' else has_table_privilege(ro.oid,table_rel.oid,'INSERT')::text end || ':update=' || case when ro.oid is null then 'ROLE_ABSENT' else has_table_privilege(ro.oid,table_rel.oid,'UPDATE')::text end || ':delete=' || case when ro.oid is null then 'ROLE_ABSENT' else has_table_privilege(ro.oid,table_rel.oid,'DELETE')::text end, ', ' order by ro.role_name) from role_oids ro), 'n/a') as details
from expected e
left join pg_catalog.pg_namespace public_ns on public_ns.nspname='public'
left join pg_catalog.pg_class any_rel on any_rel.relnamespace=public_ns.oid and any_rel.relname=e.table_name
left join pg_catalog.pg_class table_rel on table_rel.oid=any_rel.oid and table_rel.relkind in ('r','p')
group by e.table_name,public_ns.oid,any_rel.oid,any_rel.relkind,table_rel.oid,table_rel.relrowsecurity,table_rel.relforcerowsecurity,table_rel.relacl
order by e.table_name;

-- 13. Foreign-key inventory. Generated FK names are not assumed; definitions
-- and referenced tables are returned for manual comparison to source.
select
  'fk:public.' || source_table.relname || '.' || con.conname as check_name,
  'PRESENT' as status,
  'references=' || referenced_ns.nspname || '.' || referenced_table.relname || '; definition=' || pg_get_constraintdef(con.oid,true) as details
from pg_catalog.pg_constraint con
join pg_catalog.pg_class source_table on source_table.oid=con.conrelid
join pg_catalog.pg_namespace source_ns on source_ns.oid=source_table.relnamespace
join pg_catalog.pg_class referenced_table on referenced_table.oid=con.confrelid
join pg_catalog.pg_namespace referenced_ns on referenced_ns.oid=referenced_table.relnamespace
where con.contype='f' and source_ns.nspname='public' and source_table.relname in ('exercise_library_muscles','training_programs','training_program_slots','training_slot_exercises','training_sessions','training_session_exercises','training_set_logs','training_session_exercise_substitutions','training_slot_exercise_preferences')
order by source_table.relname,con.conname;

select 'preflight_complete' as check_name, 'PRESENT' as status,
  'Catalog/metadata SELECT-only preflight completed.' as details;
