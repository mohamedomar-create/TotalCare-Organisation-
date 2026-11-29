-- Results for the super admin, management and survey admins.
-- The results page now counts answers in the browser, with the same rules as the full dashboard,
-- so names and answers written differently (Amr Hakem / عمرو حاكم, Sales / المبيعات) are unified the
-- same way everywhere. This function hands over only what the results need:
--   * no author, no dates, no idea texts, no reward codes, no reasons given for nominees;
--   * rows come back in random order, so they can't be matched to when anyone answered.
create or replace function public.results_data()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  if not (is_admin() or is_management() or is_distributor()) then
    return jsonb_build_object('allowed', false);
  end if;
  return jsonb_build_object(
    'allowed', true,
    'people', (select count(*) from profiles where active and lower(email) <> private.owner_email()),
    'ideas', (select count(*) from submissions s, jsonb_array_elements_text(case when jsonb_typeof(s.answers -> 'company_ideas') = 'array' then s.answers -> 'company_ideas' else '[]'::jsonb end) x
              where s.status = 'submitted' and s.answers ->> 'v' = '2' and trim(x) <> ''),
    'answers', coalesce((
      select jsonb_agg(a order by random()) from (
        select jsonb_build_object(
          'v', 2,
          'my_dept', s.answers -> 'my_dept',
          'depts', (select coalesce(jsonb_object_agg(d.key, jsonb_strip_nulls(jsonb_build_object(
                      'score', d.value -> 'score', 'skip', d.value -> 'skip',
                      'strengths', d.value -> 'strengths', 'weaknesses', d.value -> 'weaknesses', 'ideas', d.value -> 'ideas'))), '{}'::jsonb)
                    from jsonb_each(case when jsonb_typeof(s.answers -> 'depts') = 'object' then s.answers -> 'depts' else '{}'::jsonb end) d),
          'best_managers', (select coalesce(jsonb_agg(jsonb_build_object('name', n.value -> 'name')), '[]'::jsonb)
                            from jsonb_array_elements(case when jsonb_typeof(s.answers -> 'best_managers') = 'array' then s.answers -> 'best_managers' else '[]'::jsonb end) n),
          'best_employees', (select coalesce(jsonb_agg(jsonb_build_object('name', n.value -> 'name')), '[]'::jsonb)
                            from jsonb_array_elements(case when jsonb_typeof(s.answers -> 'best_employees') = 'array' then s.answers -> 'best_employees' else '[]'::jsonb end) n),
          'best_departments', coalesce(s.answers -> 'best_departments', '[]'::jsonb),
          'company_problems', coalesce(s.answers -> 'company_problems', '[]'::jsonb),
          'company_strengths', coalesce(s.answers -> 'company_strengths', '[]'::jsonb)
        ) as a
        from submissions s
        where s.status = 'submitted' and s.answers ->> 'v' = '2'
      ) rows
    ), '[]'::jsonb)
  );
end;
$$;
revoke execute on function public.results_data() from public, anon;
grant execute on function public.results_data() to authenticated;
