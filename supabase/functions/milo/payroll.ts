// Payroll calculation — a faithful port of the "smart payroll" in app.js (loadPayrollLive),
// so Milo's numbers always match the payroll page. Reads go through the caller's RLS:
// an employee only ever gets their own row.
import { addDays, cairoDayStart, cairoMinutes, cairoToday, cairoYMD, Ctx, round2, weekdayOf } from "./shared.ts";

const WORK_DAYS = [0, 1, 2, 3, 4];
const LATE_AFTER = 9 * 60 + 30;   // 09:30
const HALF_DAY_FROM = 10 * 60;    // 10:00
const WORK_END = 17 * 60;         // 17:00

const isWorkDay = (ymd: string) => WORK_DAYS.includes(weekdayOf(ymd));

function allocateApprovedLeave(rows: any[], startKey: string, endKey: string, empId: string, profileId: string | null, quota: number) {
  const paid = new Set<string>(), over = new Set<string>(), remaining: Record<number, number> = {};
  const list = rows.filter((l) => (String(l.employee_id) === empId || (profileId && String(l.employee_profile_id) === profileId)) && l.status === "approved")
    .sort((a, b) => String(a.start_date).localeCompare(String(b.start_date)));
  for (const l of list) for (let d = String(l.start_date); d <= String(l.end_date); d = addDays(d, 1)) {
    if (!isWorkDay(d)) continue;
    const y = Number(d.slice(0, 4));
    if (remaining[y] === undefined) remaining[y] = Math.max(0, Number(quota) || 0);
    if (remaining[y] > 0) { remaining[y]--; if (d >= startKey && d < endKey) paid.add(d); }
    else if (d >= startKey && d < endKey) over.add(d);
  }
  return { paid, over, remaining };
}

export async function computePayroll(ctx: Ctx, month: string, employeeIds?: string[]) {
  const { db, companyId } = ctx;
  const [y, m] = month.split("-").map(Number);
  const startKey = `${month}-01`;
  const endKey = addDays(startKey, new Date(Date.UTC(y, m, 0)).getUTCDate());
  const rangeStart = cairoDayStart(startKey), rangeEnd = cairoDayStart(endKey);
  const today = cairoToday();
  const completedThrough = cairoMinutes(new Date()) >= WORK_END ? today : addDays(today, -1);
  const calcEndKey = endKey < addDays(completedThrough, 1) ? endKey : addDays(completedThrough, 1);

  let empQ = db.from("employees").select("id,full_name,employee_code,department,salary,join_date,leave_balance_days,profile_id,status").eq("company_id", companyId);
  if (ctx.role === "employee") empQ = empQ.eq("profile_id", ctx.userId);
  if (employeeIds?.length) empQ = empQ.in("id", employeeIds);
  const [empR, mgrR] = await Promise.all([empQ, db.from("profiles").select("id").eq("company_id", companyId).eq("role", "manager")]);
  if (empR.error) throw new Error(empR.error.message);
  const managerIds = new Set((mgrR.data || []).map((p: any) => String(p.id)));
  const staff = (empR.data || []).filter((e: any) => !managerIds.has(String(e.profile_id)));
  if (!staff.length) return { month, employees: [] };
  const ids = staff.map((e: any) => e.id);

  const [attR, leaveR, payR, absR] = await Promise.all([
    db.from("attendance").select("employee_id,employee_profile_id,check_in,check_out,status,source,late_minutes_override")
      .eq("company_id", companyId).in("employee_id", ids).gte("check_in", rangeStart.toISOString()).lt("check_in", rangeEnd.toISOString()).limit(5000),
    db.from("leaves").select("employee_id,employee_profile_id,start_date,end_date,status").eq("company_id", companyId).in("employee_id", ids).eq("status", "approved").limit(5000),
    db.from("payroll_records").select("*").eq("company_id", companyId).in("employee_id", ids).gte("month", startKey).lt("month", endKey),
    db.from("absence_deductions").select("employee_id,absence_date,notice_approved,deduction_days,manager_note,leave_balance_days_used")
      .eq("company_id", companyId).in("employee_id", ids).gte("absence_date", `${y}-01-01`).lt("absence_date", endKey),
  ]);
  for (const r of [attR, leaveR]) if (r.error) throw new Error(r.error.message);
  const decisions = new Map<string, any>((absR.data || []).map((x: any) => [`${x.employee_id}|${x.absence_date}`, x]));

  const employees = staff.map((e: any) => {
    const id = String(e.id), profileId = e.profile_id ? String(e.profile_id) : null;
    const quota = e.leave_balance_days ?? 21;
    const rows = (attR.data || []).filter((a: any) => String(a.employee_id) === id || (profileId && String(a.employee_profile_id) === profileId))
      .sort((a: any, b: any) => String(a.check_in).localeCompare(String(b.check_in)));
    const present = new Set<string>(rows.map((a: any) => cairoYMD(a.check_in)));
    const firstRow = new Map<string, any>();
    for (const a of rows) { const k = cairoYMD(a.check_in); if (!firstRow.has(k)) firstRow.set(k, a); }
    const lateDates = new Set<string>(rows.filter((a: any) => a.source === "mission"
      ? Number(a.late_minutes_override || 0) > 0
      : (a.status === "late" || cairoMinutes(a.check_in) > LATE_AFTER)).map((a: any) => cairoYMD(a.check_in)));
    const leave = allocateApprovedLeave(leaveR.data || [], startKey, endKey, id, profileId, quota);

    const fromKey = e.join_date && e.join_date > startKey ? e.join_date : startKey;
    const absentDates: string[] = [];
    let workdays = 0;
    for (let d = fromKey; d < calcEndKey; d = addDays(d, 1)) {
      if (!isWorkDay(d)) continue;
      workdays++;
      if (!present.has(d) && (!leave.paid.has(d) || leave.over.has(d))) absentDates.push(d);
    }
    const usedThisYear = (absR.data || []).filter((x: any) => String(x.employee_id) === id && Number(String(x.absence_date).slice(0, 4)) === y)
      .reduce((n: number, x: any) => n + Number(x.leave_balance_days_used || 0), 0);
    let quotaLeft = Math.max(0, Number(leave.remaining[y] ?? quota) - usedThisYear);
    const covered = new Set<string>();
    for (const k of [...absentDates].sort()) {
      if (leave.over.has(k)) continue;
      if (Number(decisions.get(`${id}|${k}`)?.leave_balance_days_used) > 0) { covered.add(k); continue; }
      if (quotaLeft > 0) { covered.add(k); quotaLeft--; }
    }

    const rec = (payR.data || []).find((r: any) => String(r.employee_id) === id) || null;
    const basic = Number(e.salary || rec?.basic_salary || 0);
    const hourly = basic / 30 / 8, halfDay = basic / 2 / 30, daily = basic / 30;
    const allowances = Number(rec?.allowances || 0);
    const overtime = rec?.overtime_hours !== null && rec?.overtime_hours !== undefined ? Number(rec.overtime_hours) * hourly * 1.5 : Number(rec?.overtime || 0);
    const lateDetail = [...lateDates].sort().map((k) => {
      const row = firstRow.get(k), mins = row ? cairoMinutes(row.check_in) : 0, half = mins >= HALF_DAY_FROM;
      return { date: k, check_in: row ? new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(row.check_in)) : null, rule: half ? "half_day" : "one_hour", amount: round2(half ? halfDay : hourly) };
    });
    const lateDeduction = lateDetail.reduce((s, x) => s + x.amount, 0);
    const absentDetail = absentDates.map((k) => {
      const days = leave.over.has(k) ? 1 : covered.has(k) ? 0 : Number(decisions.get(`${id}|${k}`)?.deduction_days || 0);
      return { date: k, covered_by_leave_balance: covered.has(k), over_quota_leave: leave.over.has(k), deduction_days: days, amount: round2(days * daily), manager_decided: decisions.has(`${id}|${k}`) };
    });
    const absenceDeduction = absentDetail.reduce((s, x) => s + x.amount, 0);
    const other = Number(rec?.deductions || 0);
    const total = lateDeduction + absenceDeduction + other;
    return {
      employee_id: id, name: e.full_name, code: e.employee_code, department: e.department,
      basic_salary: round2(basic), hourly_rate: round2(hourly), daily_rate: round2(daily),
      workdays_so_far: workdays, present_days: present.size, late_days: lateDates.size, absent_days: absentDates.length,
      paid_leave_days: leave.paid.size, remaining_leave_balance: quotaLeft,
      late_deduction: round2(lateDeduction), absence_deduction: round2(absenceDeduction),
      other_deductions: round2(other), other_deductions_reason: rec?.deductions_reason || null,
      allowances: round2(allowances), overtime: round2(overtime), overtime_hours: rec?.overtime_hours ?? null,
      total_deductions: round2(total), net_salary: round2(basic + allowances + overtime - total),
      payroll_record_status: rec?.status || "not_saved",
      late_detail: lateDetail, absent_detail: absentDetail,
      unresolved_absences: absentDetail.filter((x) => !x.covered_by_leave_balance && !x.over_quota_leave && !x.manager_decided).map((x) => x.date),
    };
  });
  return {
    month, counted_through: addDays(calcEndKey, -1),
    note: "Absences are only counted for finished work days (after 17:00).",
    employees,
  };
}
