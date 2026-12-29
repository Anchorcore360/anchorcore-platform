-- Contract branding is display metadata only; job_role_requirements remains authoritative.
alter table public.job_roles
  add column contract_brands text[] not null default '{}'::text[],
  add constraint job_roles_contract_brands_valid check (
    contract_brands <@ array['quickline','its','cityfibre']::text[]
    and cardinality(contract_brands) <= 3
    and array_position(contract_brands, null) is null
  );
update public.job_roles set contract_brands = array['quickline']::text[]
where name in ('Home Pre-Installs','QL Pre-Install MEWP') and active;
update public.job_roles set contract_brands = array['its']::text[]
where name = 'ITS - Buisness Installs' and active;
comment on column public.job_roles.contract_brands is 'Optional contract logos; does not affect job role requirements or workforce assignments.';
