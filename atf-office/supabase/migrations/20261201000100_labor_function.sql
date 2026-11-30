-- 給与を見られない担当者でも PL を出せるように、人件費を「現場別・雇用区分別の合計」で返す（個人の金額は返さない）
drop function if exists app.labor_cost_by_project(date, date);
create or replace function app.labor_cost_by_project(p_from date, p_to date)
returns table (project_id uuid, outsource boolean, amount bigint) language sql stable security definer set search_path = public as $$
  select a.project_id, e.employment_type = 'outsource', sum(a.amount)::bigint
  from payroll_allocations a
  join payroll_records r on r.id = a.payroll_record_id
  join employees e on e.id = r.employee_id
  where app.is_staff() and r.month between p_from and p_to
  group by a.project_id, e.employment_type = 'outsource'
$$;
grant execute on function app.labor_cost_by_project(date, date) to authenticated;
