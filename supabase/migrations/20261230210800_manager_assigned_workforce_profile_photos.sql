create policy "Managers read assigned workforce profile photos" on storage.objects for select to authenticated using (
bucket_id='learner-photos' and (
exists(select 1 from public.profiles p where p.photo_path=objects.name and p.account_status='active' and lower(coalesce(p.organisational_access_role,''))<>'external' and lower(coalesce(p.portal_access_role,''))<>'external' and public.is_manager_of(p.id))
or exists(select 1 from public.people pe join public.profiles p on p.id=pe.profile_id where pe.photo_path=objects.name and pe.status='active' and lower(coalesce(pe.person_type,''))<>'external' and p.account_status='active' and lower(coalesce(p.organisational_access_role,''))<>'external' and lower(coalesce(p.portal_access_role,''))<>'external' and public.is_manager_of(p.id))
));
