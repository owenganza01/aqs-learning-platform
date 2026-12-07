-- AQS: catalogue read for scripts/db-sandbox/generate-types.sh. Read-only; prints one JSON document.
-- Scope: tables and views in schema public, enum types in public, and every function in public that
-- the roles anon or authenticated may execute (the API the frontend can call).
with enums as (
  select t.typname as name, json_agg(e.enumlabel order by e.enumsortorder) as labels
  from pg_type t join pg_enum e on e.enumtypid = t.oid join pg_namespace n on n.oid = t.typnamespace
  where n.nspname = 'public'
  group by t.typname
),
cols as (
  select c.relname as rel, c.relkind as kind,
         json_agg(json_build_object(
           'name', a.attname,
           'type', format_type(a.atttypid, a.atttypmod),
           'base', coalesce(bt.typname, t.typname),
           'array', t.typcategory = 'A',
           'elem', et.typname,
           'nullable', not a.attnotnull,
           'hasDefault', a.atthasdef or a.attidentity <> ''
         ) order by a.attnum) as columns
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
  join pg_type t on t.oid = a.atttypid
  left join pg_type bt on t.typtype = 'd' and bt.oid = t.typbasetype
  left join pg_type et on et.oid = t.typelem and t.typcategory = 'A'
  where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p')
  group by c.relname, c.relkind
),
fns as (
  select p.oid, p.proname as name, p.proretset as setof, p.pronargdefaults as ndefaults,
         p.pronargs as nargs,
         coalesce(p.proargnames, array[]::text[]) as argnames,
         coalesce(p.proargmodes::text[], array_fill('i'::text, array[p.pronargs])) as argmodes,
         coalesce(p.proallargtypes, array(select unnest(p.proargtypes::oid[]))) as argtypes,
         p.prorettype
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prokind = 'f'
    and (has_function_privilege('authenticated', p.oid, 'EXECUTE') or has_function_privilege('anon', p.oid, 'EXECUTE'))
),
fnargs as (
  select f.oid, f.name, f.setof, f.ndefaults, f.nargs, f.prorettype,
         json_agg(json_build_object(
           'name', f.argnames[i],
           'mode', f.argmodes[i],
           'type', format_type(f.argtypes[i], null),
           'base', coalesce(bt.typname, t.typname),
           'array', t.typcategory = 'A',
           'elem', et.typname
         ) order by i) filter (where i is not null) as args
  from fns f
  left join lateral generate_subscripts(f.argtypes, 1) i on true
  left join pg_type t on t.oid = f.argtypes[i]
  left join pg_type bt on t.typtype = 'd' and bt.oid = t.typbasetype
  left join pg_type et on et.oid = t.typelem and t.typcategory = 'A'
  group by f.oid, f.name, f.setof, f.ndefaults, f.nargs, f.prorettype
)
select json_build_object(
  'enums', coalesce((select json_object_agg(name, labels order by name) from enums), '{}'::json),
  'relations', coalesce((select json_agg(json_build_object('name', rel, 'kind', kind, 'columns', columns) order by rel) from cols), '[]'::json),
  'functions', coalesce((select json_agg(json_build_object(
      'name', fa.name,
      'setof', fa.setof,
      'ndefaults', fa.ndefaults,
      'nargs', fa.nargs,
      'args', coalesce(fa.args, '[]'::json),
      'returns', json_build_object(
        'type', format_type(fa.prorettype, null),
        'base', coalesce(rbt.typname, rt.typname),
        'array', rt.typcategory = 'A',
        'elem', ret.typname,
        'typtype', rt.typtype,
        'relcols', (select columns from cols where cols.rel = rt.typname and rt.typtype = 'c')
      )
    ) order by fa.name, fa.oid) from fnargs fa
      join pg_type rt on rt.oid = fa.prorettype
      left join pg_type rbt on rt.typtype = 'd' and rbt.oid = rt.typbasetype
      left join pg_type ret on ret.oid = rt.typelem and rt.typcategory = 'A'), '[]'::json)
);
