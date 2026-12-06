-- Security review fixes (2026-12-06)
-- 1) Employees may no longer move a mission's geofence or reopen a finished/rejected mission.
-- 2) One attendance row per employee per Cairo day, enforced by the database (was only checked in the browser).
-- 3) Managers can read documents of their own company only.
-- 4) Fixed search_path on two trigger functions (Supabase security advisor).

BEGIN;

-- 1) missions_guard: also lock the mission location fields, and only allow the
--    "submitted for approval" status change from an active mission.
CREATE OR REPLACE FUNCTION public.missions_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
declare v_priv boolean;
begin
  if auth.uid() is null then return new; end if;
  v_priv := coalesce((select role from public.profiles where id = auth.uid()), '') = 'manager'
            or exists (select 1 from public.employees e where e.profile_id = auth.uid() and e.can_create_missions);
  if v_priv then return new; end if;
  new.company_id := old.company_id; new.employee_id := old.employee_id; new.employee_profile_id := old.employee_profile_id;
  new.title := old.title; new.destination := old.destination; new.purpose := old.purpose; new.start_date := old.start_date; new.end_date := old.end_date;
  new.start_time := old.start_time; new.end_time := old.end_time; new.transportation := old.transportation; new.expenses := old.expenses;
  new.approved_at := old.approved_at; new.approved_by := old.approved_by;
  new.location_latitude := old.location_latitude; new.location_longitude := old.location_longitude; new.location_radius := old.location_radius;
  if new.status is distinct from old.status
     and not (new.status = 'pending_approval' and old.status in ('scheduled', 'in_progress')) then
    new.status := old.status;
  end if;
  return new;
end $function$;

-- 2) one attendance record per employee per Cairo calendar day
CREATE UNIQUE INDEX IF NOT EXISTS attendance_one_per_employee_day
  ON public.attendance (employee_id, ((check_in AT TIME ZONE 'Africa/Cairo')::date));

-- 3) documents: scope the manager read access to the manager's company
DROP POLICY IF EXISTS "users view own documents" ON public.documents;
CREATE POLICY "users view own documents" ON public.documents
  FOR SELECT TO authenticated
  USING (
    employee_profile_id = (SELECT auth.uid())
    OR (company_id = (SELECT public.current_company_id()) AND (SELECT public.current_user_role()) = 'manager')
  );

-- 4) pin search_path
ALTER FUNCTION public.keep_employee_leave_balance_employee_protected() SET search_path TO 'public';
ALTER FUNCTION public.enforce_locked_company_policy() SET search_path TO 'public';

COMMIT;
