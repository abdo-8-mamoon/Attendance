// Read-only tools. Every query runs with the signed-in user's JWT, so row-level security
// decides what is visible: employees only ever see their own records.
import { computePayroll } from "./payroll.ts";
import { addDays, cairoDayStart, cairoHM, cairoMinutes, cairoToday, cairoYMD, Ctx, HR_RULES, isUuid, matchEmployees, validDate, validMonth, weekdayOf } from "./shared.ts";

type ToolDef = { type: "function"; function: { name: string; description: string; parameters: Record<string, unknown> } };
const fn = (name: string, description: string, properties: Record<string, unknown> = {}, required: string[] = []): ToolDef =>
  ({ type: "function", function: { name, description, parameters: { type: "object", properties, required, additionalProperties: false } } });
const S = (description: string) => ({ type: "string", description });
const RANGE = { from: S("YYYY-MM-DD, inclusive"), to: S("YYYY-MM-DD, inclusive") };

const COMMON: ToolDef[] = [
  fn("get_current_datetime", "Current date, time and weekday in Cairo. Use it to resolve words like today, yesterday, this month."),
  fn("get_company_rules", "Official HR rules (working hours, lateness, deductions, overtime, leave) and the company's check-in locations."),
  fn("search_company_knowledge", "Search facts the manager saved in Milo's company memory (policies, contacts, procedures).", { query: S("keywords; empty for everything") }),
  fn("get_colleagues", "Company employee directory: name, department, job title, phone, email. No salaries.", { query: S("optional name/department filter") }),
];

const EMPLOYEE: ToolDef[] = [
  fn("get_my_profile", "The signed-in employee's own record: code, department, job title, join date, salary, annual leave quota and remaining leave days."),
  fn("get_my_attendance", "The employee's own check-ins/check-outs with lateness for a date range (default: this month), plus last_attendance_any_month (latest check-ins ever — use it for 'آخر مرة حضرت').", RANGE),
  fn("get_my_leaves", "The employee's own leave requests and leave balance for a year.", { year: { type: "integer" } }),
  fn("get_my_payroll", "The employee's own computed salary for a month: present/late/absent days, every deduction with its reason, overtime, net. Always use this for salary or deduction questions.", { month: S("YYYY-MM, default current month") }),
  fn("get_my_missions", "The employee's own missions and their check-in reports."),
  fn("get_my_tasks", "Tasks assigned to the employee."),
  fn("get_my_notifications", "The employee's notifications from today."),
];

const MANAGER: ToolDef[] = [
  fn("find_employees", "Find employees by name (Arabic or English, any spelling) or code. Returns ids needed by other tools.", { query: S("name or code") }, ["query"]),
  fn("list_employees", "List all employees with department, job, salary, annual leave quota AND remaining leave days this year (leave_remaining), status and mission permission.", { status: S("active | inactive | all (default active)"), department: S("optional") }),
  fn("get_employee", "Full record of one employee: this year's leave balance, LAST attendance ever (last_attendance, any month) and missions count by status. Use it for 'آخر مرة حضر' questions.", { employee_id: S("uuid from find_employees") }, ["employee_id"]),
  fn("get_today_overview", "Who is present, late, on leave, on a mission, or not checked in on a day (default today).", { date: S("YYYY-MM-DD") }),
  fn("get_attendance", "Raw attendance rows for a date range, optionally for one employee.", { ...RANGE, employee_id: S("optional uuid") }),
  fn("get_attendance_report", "Per-employee attendance totals for a range: expected, present, late days, late minutes (after 09:00), absences, leave, hours. Pass employee_id when the question is about one person.", { ...RANGE, employee_id: S("optional uuid — only this employee's row") }, ["from", "to"]),
  fn("get_leaves", "Leave requests filtered by status and/or employee.", { status: S("pending | approved | rejected | all (default all)"), employee_id: S("optional uuid"), year: { type: "integer" } }),
  fn("get_leave_report", "Per-employee leave balances for a year: annual quota, used, pending and REMAINING (annual_remaining), plus emergency/sick usage. Best tool for 'leave balance of everyone'.", { year: { type: "integer" } }),
  fn("get_payroll", "Computed payroll for a month — exactly what the payroll page shows: deductions with reasons, overtime, net, unresolved absences. Use for any salary/deduction question.", { month: S("YYYY-MM, default current month"), employee_id: S("optional uuid") }),
  fn("get_missions", "Missions with status, assignee, dates and whether a check-in report exists.", { status: S("scheduled | in_progress | pending_approval | completed | all"), employee_id: S("optional uuid") }),
  fn("get_tasks", "Tasks with assignee, priority, due date and status.", { status: S("optional"), employee_id: S("optional uuid") }),
  fn("get_absence_decisions", "Saved absence decisions (deduction days, leave balance used) for a month.", { month: S("YYYY-MM"), employee_id: S("optional uuid") }),
  fn("get_analytics", "Company attendance trends for a range (max 120 days): daily present/late/absent and per-department rates.", RANGE, ["from", "to"]),
];

export function readToolDefs(ctx: Ctx): ToolDef[] {
  // Employees work on their own data only: no colleague directory.
  return ctx.role === "manager" ? [...COMMON, ...MANAGER] : [...COMMON.filter((d) => d.function.name !== "get_colleagues"), ...EMPLOYEE];
}
export const READ_TOOL_NAMES = new Set([...COMMON, ...EMPLOYEE, ...MANAGER].map((d) => d.function.name));

const monthStart = () => cairoToday().slice(0, 8) + "01";
const must = (r: any) => { if (r.error) throw new Error(r.error.message); return r.data; };
const dayRange = (from: string, to: string) => ({ start: cairoDayStart(from).toISOString(), end: cairoDayStart(addDays(to, 1)).toISOString() });
function range(args: any, maxDays = 370) {
  const to = validDate(args.to) ? args.to : cairoToday();
  let from = validDate(args.from) ? args.from : monthStart();
  if (from > to) from = to;
  if ((Date.parse(to) - Date.parse(from)) / 864e5 > maxDays) from = addDays(to, -maxDays);
  return { from, to };
}
const lateMinutes = (iso: string) => Math.max(0, cairoMinutes(iso) - 9 * 60);
function attendanceRow(a: any) {
  return {
    date: cairoYMD(a.check_in), weekday: weekdayOf(cairoYMD(a.check_in)), check_in: cairoHM(a.check_in),
    check_out: a.check_out ? cairoHM(a.check_out) : null, hours: a.work_hours ?? null, status: a.status, source: a.source,
    minutes_after_9: a.source === "mission" ? Number(a.late_minutes_override || 0) : lateMinutes(a.check_in),
    ...(a.employees ? { employee: a.employees.full_name, code: a.employees.employee_code } : {}),
  };
}
async function balancesById(ctx: Ctx, ids?: string[]) {
  const r = await ctx.db.rpc("leave_balances", { p_employee_ids: ids?.length ? ids : null, p_year: Number(cairoToday().slice(0, 4)) });
  return new Map<string, any>((r.data || []).map((b: any) => [String(b.employee_id), b]));
}
async function staffList(ctx: Ctx) {
  const [emp, mgr] = await Promise.all([
    ctx.db.from("employees").select("id,full_name,employee_code,department,job_title,phone,email,salary,join_date,leave_balance_days,status,can_create_missions,profile_id").eq("company_id", ctx.companyId).order("full_name"),
    ctx.db.from("profiles").select("id").eq("company_id", ctx.companyId).eq("role", "manager"),
  ]);
  const managers = new Set((mgr.data || []).map((p: any) => String(p.id)));
  return (must(emp) || []).map((e: any) => ({ ...e, is_manager: managers.has(String(e.profile_id)) }));
}

export async function runReadTool(ctx: Ctx, name: string, args: any): Promise<unknown> {
  const { db, companyId } = ctx;
  switch (name) {
    case "get_current_datetime": {
      const now = new Date(), date = cairoToday();
      return { date, time: cairoHM(now), weekday: new Intl.DateTimeFormat(ctx.lang === "en" ? "en-US" : "ar-EG", { weekday: "long", timeZone: "Africa/Cairo" }).format(now), is_workday: [0, 1, 2, 3, 4].includes(weekdayOf(date)), timezone: "Africa/Cairo" };
    }
    case "get_company_rules": {
      const loc = await db.from("company_locations").select("name,radius,active").eq("company_id", companyId);
      return { rules: HR_RULES[ctx.lang], check_in_locations: (loc.data || []).filter((l: any) => l.active).map((l: any) => ({ name: l.name, radius_m: l.radius })) };
    }
    case "search_company_knowledge": {
      const rows = must(await db.from("assistant_knowledge").select("title,content,audience,updated_at").eq("company_id", companyId).order("updated_at", { ascending: false }).limit(100)) || [];
      const q = String(args.query || "").trim();
      if (!q) return rows.slice(0, 30);
      const words = q.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
      return rows.map((r: any) => ({ r, s: words.filter((w) => `${r.title} ${r.content}`.toLowerCase().includes(w)).length })).filter((x: any) => x.s > 0).sort((a: any, b: any) => b.s - a.s).slice(0, 10).map((x: any) => x.r);
    }
    case "get_colleagues": {
      if (ctx.role !== "manager") return { error: "Not available: employees can only see their own data." };
      const rows = must(await db.rpc("employee_directory")) || [];
      const q = String(args.query || "").trim();
      const list = q ? matchEmployees(q, rows).concat(rows.filter((r: any) => String(r.department || "").includes(q)) as any) : rows;
      return [...new Map(list.map((r: any) => [r.id, r])).values()].slice(0, 60).map((r: any) => ({ name: r.full_name, department: r.department, job_title: r.job_title, phone: r.phone, email: r.email }));
    }

    // ---------------- employee self-service ----------------
    case "get_my_profile": {
      const e = must(await db.from("employees").select("id,employee_code,full_name,email,phone,department,job_title,salary,join_date,leave_balance_days,status,can_create_missions").eq("profile_id", ctx.userId).eq("company_id", companyId).maybeSingle());
      if (!e) return { note: "No employee record is linked to this account." };
      const b = (await balancesById(ctx, [e.id])).get(String(e.id));
      const { leave_balance_days, id: _id, ...rest } = e;
      return { ...rest, annual_leave_quota: leave_balance_days, leave_used: b?.approved ?? null, leave_pending: b?.pending ?? null, leave_remaining: b?.remaining ?? null };
    }
    case "get_my_attendance": {
      const { from, to } = range(args), r = dayRange(from, to);
      const rows = must(await db.from("attendance").select("check_in,check_out,work_hours,status,source,late_minutes_override").eq("employee_profile_id", ctx.userId).gte("check_in", r.start).lt("check_in", r.end).order("check_in")) || [];
      const list = rows.map(attendanceRow);
      const last = must(await db.from("attendance").select("check_in,check_out,work_hours,status,source,late_minutes_override").eq("employee_profile_id", ctx.userId).order("check_in", { ascending: false }).limit(3)) || [];
      return { from, to, days_present: list.length, days_late_after_0930: list.filter((x: any) => x.minutes_after_9 > 30).length, records: list,
        last_attendance_any_month: last.map(attendanceRow) };
    }
    case "get_my_leaves": {
      const year = Number(args.year) || Number(cairoToday().slice(0, 4));
      if (!ctx.employee) return { note: "No employee record is linked to this account." };
      const [leaves, bal] = await Promise.all([
        db.from("leaves").select("id,leave_type,start_date,end_date,days,status,reason,rejection_reason,created_at").eq("employee_id", ctx.employee.id).gte("start_date", `${year}-01-01`).lte("start_date", `${year}-12-31`).order("start_date"),
        db.rpc("leave_balances", { p_employee_ids: [ctx.employee.id], p_year: year }),
      ]);
      const b = (bal.data || [])[0] || null;
      return { year, balance: b ? { annual_quota: b.quota, used: b.approved, pending: b.pending, remaining: b.remaining } : null, requests: must(leaves) };
    }
    case "get_my_payroll": {
      const month = validMonth(args.month) ? args.month : cairoToday().slice(0, 7);
      const p = await computePayroll(ctx, month);
      return { ...p, employees: undefined, me: p.employees[0] || null };
    }
    case "get_my_missions": {
      if (!ctx.employee) return [];
      const [ms, rep] = await Promise.all([
        db.from("missions").select("id,title,destination,purpose,start_date,end_date,status,transportation,expenses,approved_at").eq("employee_id", ctx.employee.id).order("created_at", { ascending: false }).limit(50),
        db.from("mission_attendance").select("mission_id,check_in").eq("employee_profile_id", ctx.userId).limit(200),
      ]);
      const reps = new Map((rep.data || []).map((x: any) => [x.mission_id, x.check_in]));
      return (must(ms) || []).map((m: any) => ({ ...m, executed_at: reps.has(m.id) ? `${cairoYMD(reps.get(m.id) as string)} ${cairoHM(reps.get(m.id) as string)}` : null }));
    }
    case "get_my_tasks": {
      if (!ctx.employee) return [];
      return must(await db.from("tasks").select("id,title,description,priority,due_date,status,created_at").eq("employee_id", ctx.employee.id).order("created_at", { ascending: false }).limit(50));
    }
    case "get_my_notifications":
      return must(await db.from("notifications").select("title,message,read_at,created_at").eq("user_id", ctx.userId).order("created_at", { ascending: false }).limit(30));

    // ---------------- manager ----------------
    case "find_employees": {
      const staff = await staffList(ctx);
      return matchEmployees(String(args.query || ""), staff).slice(0, 8).map((e: any) => ({ id: e.id, name: e.full_name, code: e.employee_code, department: e.department, job_title: e.job_title, status: e.status, is_manager: e.is_manager, match: Math.round(e.match * 100) / 100 }));
    }
    case "list_employees": {
      const status = String(args.status || "active"), dept = String(args.department || "").trim();
      const [staff, bal] = await Promise.all([staffList(ctx), balancesById(ctx)]);
      const list = staff.filter((e: any) => (status === "all" || e.status === status) && (!dept || String(e.department || "").includes(dept)));
      const staffOnly = list.filter((e: any) => !e.is_manager).length;
      return { count_all: list.length, employees_count_without_managers: staffOnly, managers_count: list.length - staffOnly,
        note: "When asked how many employees, answer employees_count_without_managers and mention managers separately.", employees: list.map((e: any) => { const b = bal.get(String(e.id)); return { id: e.id, name: e.full_name, code: e.employee_code, department: e.department, job_title: e.job_title, salary: e.salary,
        annual_leave_quota: e.leave_balance_days, leave_used: b?.approved ?? null, leave_pending: b?.pending ?? null, leave_remaining: b?.remaining ?? null,
        join_date: e.join_date, status: e.status, can_create_missions: e.can_create_missions, is_manager: e.is_manager, phone: e.phone, email: e.email }; }) };
    }
    case "get_employee": {
      if (!isUuid(args.employee_id)) return { error: "employee_id must come from find_employees" };
      const e = must(await db.from("employees").select("*").eq("id", args.employee_id).eq("company_id", companyId).maybeSingle());
      if (!e) return { error: "Employee not found" };
      const [bm, last, ms] = await Promise.all([
        balancesById(ctx, [e.id]),
        db.from("attendance").select("check_in,check_out,work_hours,status,source,late_minutes_override").eq("employee_id", e.id).order("check_in", { ascending: false }).limit(3),
        db.from("missions").select("status").eq("employee_id", e.id).limit(500),
      ]);
      const b = bm.get(String(e.id));
      const byStatus: Record<string, number> = {};
      for (const m of ms.data || []) byStatus[m.status] = (byStatus[m.status] || 0) + 1;
      const { leave_balance_days, ...rest } = e;
      return { ...rest, annual_leave_quota: leave_balance_days, leave_used: b?.approved ?? null, leave_pending: b?.pending ?? null, leave_remaining: b?.remaining ?? null,
        last_attendance: (last.data || []).map(attendanceRow), missions_total: (ms.data || []).length, missions_by_status: byStatus };
    }
    case "get_today_overview": {
      const date = validDate(args.date) ? args.date : cairoToday(), r = dayRange(date, date);
      const [staff, att, lv, ms] = await Promise.all([
        staffList(ctx),
        db.from("attendance").select("employee_id,check_in,check_out,status,source,late_minutes_override").eq("company_id", companyId).gte("check_in", r.start).lt("check_in", r.end),
        db.from("leaves").select("employee_id,leave_type").eq("company_id", companyId).eq("status", "approved").lte("start_date", date).gte("end_date", date),
        db.from("missions").select("employee_id,title,status,start_date,end_date").eq("company_id", companyId).in("status", ["scheduled", "in_progress", "pending_approval", "completed"]).limit(500),
      ]);
      const missionsToday = (ms.data || []).filter((m: any) => (!m.start_date || m.start_date <= date) && (!m.end_date || m.end_date >= date));
      const active = staff.filter((e: any) => e.status === "active" && !e.is_manager);
      const attBy = new Map((att.data || []).map((a: any) => [String(a.employee_id), a]));
      const leaveBy = new Map((lv.data || []).map((l: any) => [String(l.employee_id), l]));
      const missionBy = new Map(missionsToday.map((m: any) => [String(m.employee_id), m]));
      const out: Record<string, any[]> = { present_on_time: [], late: [], on_leave: [], on_mission: [], not_checked_in: [] };
      for (const e of active) {
        const a: any = attBy.get(String(e.id));
        if (a) {
          const row = attendanceRow(a);
          (row.minutes_after_9 > 30 ? out.late : out.present_on_time).push({ name: e.full_name, check_in: row.check_in, check_out: row.check_out, minutes_after_9: row.minutes_after_9, source: a.source });
        } else if (leaveBy.has(String(e.id))) out.on_leave.push({ name: e.full_name, type: (leaveBy.get(String(e.id)) as any).leave_type });
        else if (missionBy.has(String(e.id))) out.on_mission.push({ name: e.full_name, mission: (missionBy.get(String(e.id)) as any).title });
        else out.not_checked_in.push({ name: e.full_name });
      }
      const isWorkday = [0, 1, 2, 3, 4].includes(weekdayOf(date));
      const dayOver = date < cairoToday() || (date === cairoToday() && cairoMinutes(new Date()) >= 17 * 60);
      const pendingKey = !isWorkday ? "not_checked_in_day_off" : dayOver ? "absent" : "not_checked_in_yet";
      out[pendingKey] = out.not_checked_in; delete out.not_checked_in;
      return { date, now: cairoHM(new Date()), is_workday: isWorkday, workday_finished: dayOver,
        note: !isWorkday ? "Weekly day off — nobody is expected." : dayOver ? "Workday finished: people who did not check in (and are not on leave/mission) are absent." : "Workday NOT finished yet: people who have not checked in are NOT absent — say 'لسه ما سجّلوش حضور', never call them absent.",
        active_staff: active.length, counts: Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.length])), ...out };
    }
    case "get_attendance": {
      const { from, to } = range(args, isUuid(args.employee_id) ? 370 : 92), r = dayRange(from, to);
      let q = db.from("attendance").select("check_in,check_out,work_hours,status,source,late_minutes_override,employees(full_name,employee_code)").eq("company_id", companyId).gte("check_in", r.start).lt("check_in", r.end).order("check_in").limit(600);
      if (isUuid(args.employee_id)) q = q.eq("employee_id", args.employee_id);
      const rows = must(await q) || [];
      return { from, to, count: rows.length, records: rows.map(attendanceRow) };
    }
    case "get_attendance_report": {
      const { from, to } = range(args, 366);
      const rows = must(await db.rpc("report_attendance", { p_from: from, p_to: to })) || [];
      const list = isUuid(args.employee_id) ? rows.filter((x: any) => String(x.employee_id) === args.employee_id) : rows;
      const sum = (k: string) => list.reduce((n: number, x: any) => n + (Number(x[k]) || 0), 0);
      return { from, to, totals: { employees: list.length, present_days: sum("present_days"), late_days: sum("late_days"), late_minutes: sum("late_minutes"), absent_days: sum("absent_days"), leave_days: sum("leave_days") },
        most_late: (() => {
          const top = (k: string) => { const max = Math.max(0, ...list.map((x: any) => Number(x[k]) || 0)); return max ? { value: max, employees: list.filter((x: any) => Number(x[k]) === max).map((x: any) => x.full_name) } : null; };
          return { by_late_days: top("late_days"), by_late_minutes: top("late_minutes") };
        })(),
        note: "Use totals for company-wide figures and most_late for 'who was late the most' (ties are listed together); do not add or rank rows yourself.", rows: list };
    }
    case "get_leaves": {
      let q = db.from("leaves").select("id,leave_type,start_date,end_date,days,status,reason,rejection_reason,created_at,balance_days,employees(full_name,employee_code)").eq("company_id", companyId).order("created_at", { ascending: false }).limit(150);
      if (args.status && args.status !== "all") q = q.eq("status", args.status);
      if (isUuid(args.employee_id)) q = q.eq("employee_id", args.employee_id);
      if (args.year) q = q.gte("start_date", `${args.year}-01-01`).lte("start_date", `${args.year}-12-31`);
      return (must(await q) || []).map((l: any) => ({ ...l, employees: undefined, employee: l.employees?.full_name, code: l.employees?.employee_code }));
    }
    case "get_leave_report":
      return must(await db.rpc("report_leaves", { p_year: Number(args.year) || Number(cairoToday().slice(0, 4)) }));
    case "get_payroll": {
      const month = validMonth(args.month) ? args.month : cairoToday().slice(0, 7);
      const p = await computePayroll(ctx, month, isUuid(args.employee_id) ? [args.employee_id] : undefined);
      if (!isUuid(args.employee_id)) {
        // company-wide: keep the detail light so every employee fits
        return { ...p, employees: p.employees.map((e: any) => ({ ...e, late_detail: undefined, absent_detail: undefined, late_dates: e.late_detail.map((x: any) => `${x.date} ${x.check_in}`) })),
          totals: { basic: p.employees.reduce((s: number, e: any) => s + e.basic_salary, 0), deductions: p.employees.reduce((s: number, e: any) => s + e.total_deductions, 0), net: p.employees.reduce((s: number, e: any) => s + e.net_salary, 0) } };
      }
      return p;
    }
    case "get_missions": {
      let q = db.from("missions").select("id,title,destination,purpose,start_date,end_date,status,expenses,transportation,approved_at,employee_id,employees(full_name,employee_code)").eq("company_id", companyId).order("created_at", { ascending: false }).limit(120);
      if (args.status && args.status !== "all") q = q.eq("status", args.status);
      if (isUuid(args.employee_id)) q = q.eq("employee_id", args.employee_id);
      const rows = must(await q) || [];
      const ids = rows.map((m: any) => m.id);
      const rep = ids.length ? await db.from("mission_attendance").select("mission_id,check_in,location_url").in("mission_id", ids) : { data: [] };
      const reps = new Map((rep.data || []).map((x: any) => [x.mission_id, x]));
      const byStatus: Record<string, number> = {};
      for (const m of rows) byStatus[m.status] = (byStatus[m.status] || 0) + 1;
      return { count: rows.length, count_by_status: byStatus, missions: rows.map((m: any) => ({ ...m, employees: undefined, employee: m.employees?.full_name, code: m.employees?.employee_code, report: reps.has(m.id) ? { executed_at: `${cairoYMD((reps.get(m.id) as any).check_in)} ${cairoHM((reps.get(m.id) as any).check_in)}`, location: (reps.get(m.id) as any).location_url } : null })) };
    }
    case "get_tasks": {
      let q = db.from("tasks").select("id,title,description,priority,due_date,status,created_at,employees(full_name)").eq("company_id", companyId).order("created_at", { ascending: false }).limit(150);
      if (args.status) q = q.eq("status", args.status);
      if (isUuid(args.employee_id)) q = q.eq("employee_id", args.employee_id);
      return (must(await q) || []).map((x: any) => ({ ...x, employees: undefined, employee: x.employees?.full_name }));
    }
    case "get_absence_decisions": {
      const month = validMonth(args.month) ? args.month : cairoToday().slice(0, 7);
      const [y, m] = month.split("-").map(Number);
      let q = db.from("absence_deductions").select("absence_date,deduction_days,leave_balance_days_used,leave_balance_auto,manager_note,employees(full_name)").eq("company_id", companyId).gte("absence_date", `${month}-01`).lt("absence_date", addDays(`${month}-01`, new Date(Date.UTC(y, m, 0)).getUTCDate())).order("absence_date");
      if (isUuid(args.employee_id)) q = q.eq("employee_id", args.employee_id);
      return (must(await q) || []).map((x: any) => ({ ...x, employees: undefined, employee: x.employees?.full_name }));
    }
    case "get_analytics": {
      const { from, to } = range(args, 120);
      const [daily, dept] = await Promise.all([db.rpc("analytics_attendance_daily", { p_from: from, p_to: to }), db.rpc("analytics_departments", { p_from: from, p_to: to })]);
      return { from, to, daily: must(daily), departments: must(dept) };
    }
  }
  return { error: `Unknown tool ${name}` };
}
