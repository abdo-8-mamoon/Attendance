// Write actions. Milo never changes data directly: a tool call only PREPARES a proposal that the
// user must confirm in a card; confirmAction() then re-validates and executes it with the user's JWT.
import { addDays, cairoAt, cairoDayStart, cairoHM, cairoMinutes, cairoYMD, Ctx, isUuid, Json, t, validDate, validMonth, validTime } from "./shared.ts";

type ToolDef = { type: "function"; function: { name: string; description: string; parameters: Record<string, unknown> } };
const S = (description: string) => ({ type: "string", description });

const MANAGER_ACTIONS = ["employee_create", "employee_update", "employee_reset_password", "employee_delete", "payroll_upsert", "absence_decision",
  "attendance_fix", "mission_save", "mission_approve", "mission_delete", "task_create", "notify_employees", "knowledge_save"] as const;

export function writeToolDefs(ctx: Ctx): ToolDef[] {
  if (ctx.role === "employee") return [
    { type: "function", function: { name: "draft_leave_request", description: "Prepare a leave request for the employee (they confirm it in a card). Needs start and end dates.", parameters: { type: "object", properties: { start_date: S("YYYY-MM-DD"), end_date: S("YYYY-MM-DD"), reason: S("reason, may be empty") }, required: ["start_date", "end_date", "reason"], additionalProperties: false } } },
    { type: "function", function: { name: "prepare_my_leave_change", description: "Prepare editing or cancelling one of the employee's PENDING leave requests (id from get_my_leaves).", parameters: { type: "object", properties: { operation: { type: "string", enum: ["edit", "delete"] }, request_id: S("leave id"), start_date: S("YYYY-MM-DD"), end_date: S("YYYY-MM-DD"), reason: S("") }, required: ["operation", "request_id"], additionalProperties: false } } },
    { type: "function", function: { name: "request_punch_correction", description: "Prepare a request to the managers to correct a missing or wrong check-in/check-out.", parameters: { type: "object", properties: { date: S("YYYY-MM-DD"), check_in_time: S("HH:MM if known"), check_out_time: S("HH:MM if known"), reason: S("what happened") }, required: ["date", "reason"], additionalProperties: false } } },
  ];
  return [
    { type: "function", function: { name: "prepare_leave_decision", description: "Prepare approving or rejecting a pending leave request (id from get_leaves).", parameters: { type: "object", properties: { leave_id: S("leave id"), decision: { type: "string", enum: ["approved", "rejected"] }, rejection_reason: S("optional") }, required: ["leave_id", "decision"], additionalProperties: false } } },
    { type: "function", function: { name: "prepare_manager_action", description:
      "Prepare ONE manager action for confirmation: employee_create (full_name, email, phone, optional department/job_title/salary/join_date/leave_balance_days/can_create_missions), " +
      "employee_update (employee_id + changed fields), employee_reset_password (employee_id), employee_delete (employee_id — permanent), " +
      "payroll_upsert (employee_id, month, allowances, overtime_hours, deductions, deductions_reason, payroll_status), absence_decision (employee_id, absence_date, deduction_days, manager_note), " +
      "attendance_fix (employee_id, date, check_in_time, optional check_out_time — add or correct a day's attendance), " +
      "mission_save (employee_id, title, destination, purpose, start_date, end_date, transportation, expenses, mission_status; mission_id to edit), mission_approve (mission_id), mission_delete (mission_id), " +
      "task_create (employee_id, title, description, priority, due_date), notify_employees (message_title, message_body; employee_id for one person or omit for everyone), " +
      "knowledge_save (knowledge_title, knowledge_content, knowledge_audience) only when the manager explicitly asks Milo to remember something. Ids come from the read tools.",
      parameters: { type: "object", properties: {
        action: { type: "string", enum: [...MANAGER_ACTIONS] }, employee_id: S("uuid"), mission_id: S("uuid"),
        full_name: S(""), email: S(""), phone: S(""), department: S(""), job_title: S(""), salary: { type: "number" }, leave_balance_days: { type: "integer" }, join_date: S("YYYY-MM-DD"), can_create_missions: { type: "boolean" },
        month: S("YYYY-MM"), allowances: { type: "number" }, overtime_hours: { type: "number" }, deductions: { type: "number" }, deductions_reason: S(""), payroll_status: { type: "string", enum: ["draft", "paid"] },
        absence_date: S("YYYY-MM-DD"), deduction_days: { type: "number" }, manager_note: S(""),
        date: S("YYYY-MM-DD"), check_in_time: S("HH:MM"), check_out_time: S("HH:MM"),
        title: S(""), destination: S(""), purpose: S(""), start_date: S("YYYY-MM-DD"), end_date: S("YYYY-MM-DD"), transportation: S(""), expenses: { type: "number" }, mission_status: { type: "string", enum: ["scheduled", "in_progress", "completed"] },
        description: S(""), priority: { type: "string", enum: ["low", "medium", "high"] }, due_date: S("YYYY-MM-DD"),
        message_title: S(""), message_body: S(""),
        knowledge_title: S(""), knowledge_content: S(""), knowledge_audience: { type: "string", enum: ["manager_only", "all_staff"] },
      }, required: ["action"], additionalProperties: false } } },
  ];
}
export const WRITE_TOOL_NAMES = new Set(["draft_leave_request", "prepare_my_leave_change", "request_punch_correction", "prepare_leave_decision", "prepare_manager_action"]);

const strip = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ""));
async function employeeOf(ctx: Ctx, id: unknown) {
  if (!isUuid(id)) return null;
  const r = await ctx.db.from("employees").select("id,full_name,employee_code,salary,profile_id,status").eq("id", id).eq("company_id", ctx.companyId).maybeSingle();
  return r.data || null;
}

/** Validate a write-tool call. Returns {proposal} on success or {need} telling the model what is missing. */
export async function prepareProposal(ctx: Ctx, name: string, a: Record<string, any>): Promise<{ proposal?: Json; need?: string }> {
  const L = ctx.lang;
  if (name === "draft_leave_request") {
    if (!validDate(a.start_date) || !validDate(a.end_date) || a.end_date < a.start_date) return { need: "Ask for a valid start and end date." };
    return { proposal: { type: "submit_leave", start_date: a.start_date, end_date: a.end_date, reason: String(a.reason || "").trim().slice(0, 400) } };
  }
  if (name === "prepare_my_leave_change") {
    if (!ctx.employee || !isUuid(a.request_id) || !["edit", "delete"].includes(a.operation)) return { need: "Call get_my_leaves and pick a pending request id." };
    const cur = await ctx.db.from("leaves").select("id,start_date,end_date,reason,status").eq("id", a.request_id).eq("employee_id", ctx.employee.id).eq("status", "pending").maybeSingle();
    if (!cur.data) return { need: "That request is not pending or is not the employee's. Tell them and list their pending requests." };
    const p = { type: "employee_leave_change", operation: a.operation, request_id: cur.data.id, start_date: a.start_date || cur.data.start_date, end_date: a.end_date || cur.data.end_date, reason: a.reason ?? cur.data.reason ?? "" };
    if (!validDate(p.start_date) || !validDate(p.end_date) || p.end_date < p.start_date) return { need: "Ask for valid new dates." };
    return { proposal: p };
  }
  if (name === "request_punch_correction") {
    if (!validDate(a.date) || !String(a.reason || "").trim()) return { need: "Ask which date and what happened." };
    for (const k of ["check_in_time", "check_out_time"]) if (a[k] && !validTime(a[k])) return { need: "Times must be HH:MM (24h)." };
    return { proposal: strip({ type: "punch_correction", date: a.date, check_in_time: a.check_in_time, check_out_time: a.check_out_time, reason: String(a.reason).trim().slice(0, 400) }) };
  }
  if (name === "prepare_leave_decision") {
    if (!isUuid(a.leave_id) || !["approved", "rejected"].includes(a.decision)) return { need: "Call get_leaves with status pending and use the request id." };
    const r = await ctx.db.from("leaves").select("id,start_date,end_date,days,reason,employees!inner(full_name,employee_code)").eq("id", a.leave_id).eq("company_id", ctx.companyId).eq("status", "pending").maybeSingle();
    if (!r.data) return { need: "No pending request with that id. Re-check with get_leaves." };
    const e = (r.data as any).employees || {};
    return { proposal: { type: "leave_decision", leave_id: r.data.id, decision: a.decision, rejection_reason: String(a.rejection_reason || "").slice(0, 240), employee_name: e.full_name, employee_code: e.employee_code, start_date: r.data.start_date, end_date: r.data.end_date, days: r.data.days, reason: r.data.reason } };
  }
  if (name === "prepare_manager_action") {
    const action = String(a.action || "");
    if (!(MANAGER_ACTIONS as readonly string[]).includes(action)) return { need: "Unsupported action." };
    const p: Json = { type: "manager_action", ...strip(a) };
    const needsEmployee = !["employee_create", "knowledge_save", "mission_approve", "mission_delete", "notify_employees"].includes(action) || (action === "notify_employees" && a.employee_id);
    if (needsEmployee) {
      const e = await employeeOf(ctx, a.employee_id);
      if (!e) return { need: "You need the employee's id: call find_employees with the name the user gave, then call this tool again (do not ask the user for an id)." };
      Object.assign(p, { employee_name: e.full_name, employee_code: e.employee_code });
    }
    if (["mission_approve", "mission_delete"].includes(action) || (action === "mission_save" && a.mission_id)) {
      const m = isUuid(a.mission_id) ? (await ctx.db.from("missions").select("id,title,status,employees(full_name)").eq("id", a.mission_id).eq("company_id", ctx.companyId).maybeSingle()).data : null;
      if (!m) return { need: "Find the mission with get_missions and pass its id." };
      if (action === "mission_approve" && m.status !== "pending_approval") return { need: `That mission's status is ${m.status}; only missions pending approval can be approved.` };
      Object.assign(p, { mission_title: m.title, employee_name: (m as any).employees?.full_name });
    }
    if (action === "employee_create") {
      const missing = [!String(a.full_name || "").trim() && "full name", !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(a.email || "").trim()) && "a valid email", String(a.phone || "").replace(/\D/g, "").length < 7 && "phone number"].filter(Boolean);
      if (missing.length) return { need: `Still missing: ${missing.join(", ")}. Ask ONLY for that, in one short question. Do not mention optional fields.` };
      const dup = await ctx.db.from("employees").select("full_name,employee_code").eq("company_id", ctx.companyId).ilike("email", String(a.email).trim()).maybeSingle();
      if (dup.data) return { need: `That email already belongs to ${dup.data.full_name} (${dup.data.employee_code}). Tell the manager and ask for another email.` };
      p.email = String(a.email).trim().toLowerCase();
    }
    if (action === "payroll_upsert" && !validMonth(a.month)) return { need: "Ask which month (YYYY-MM)." };
    if (action === "payroll_upsert" && Number(a.deductions) > 0 && !String(a.deductions_reason || "").trim()) return { need: "Ask for the reason of the deduction." };
    if (action === "absence_decision" && (!validDate(a.absence_date) || a.deduction_days === undefined)) return { need: "Ask for the absence date and number of deduction days." };
    if (action === "attendance_fix" && (!validDate(a.date) || !validTime(a.check_in_time) || (a.check_out_time && !validTime(a.check_out_time)))) return { need: "Ask for the date and check-in time (HH:MM), optionally check-out." };
    if (action === "mission_save" && !a.mission_id && !String(a.title || "").trim()) return { need: "Ask for the mission title." };
    if (action === "task_create" && !String(a.title || "").trim()) return { need: "Ask for the task title." };
    if (action === "notify_employees" && (!String(a.message_title || "").trim() || !String(a.message_body || "").trim())) return { need: "Ask for the notification title and text." };
    if (action === "knowledge_save") {
      if (String(a.knowledge_title || "").trim().length < 3 || String(a.knowledge_content || "").trim().length < 5) return { need: "Ask for what exactly to remember." };
      if (/password|كلمة\s*المرور|token|api\s*key|رقم\s*(قومي|هوية)|national\s*id/i.test(`${a.knowledge_title} ${a.knowledge_content}`)) return { need: "Do not store passwords or ID numbers; tell the manager briefly." };
      p.knowledge_audience = a.knowledge_audience === "all_staff" ? "all_staff" : "manager_only";
    }
    if (action === "notify_employees" && !a.employee_id) p.employee_name = t(L, "كل الموظفين", "All employees");
    return { proposal: p };
  }
  return { need: "Unknown tool." };
}

// ======================= execution after the user confirms =======================
type Result = { status: number; payload: Json };
const ok = (answer: string, extra: Json = {}): Result => ({ status: 200, payload: { answer, ...extra } });
const fail = (status: number, error: string): Result => ({ status, payload: { error } });
const nonNeg = (v: unknown, label: string) => { const n = Number(String(v ?? 0).replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/[,\s٬]/g, "")); if (!Number.isFinite(n) || n < 0) throw new Error(`${label}: invalid number`); return n; };
const fnUrl = (slug: string) => `${Deno.env.get("SUPABASE_URL")}/functions/v1/${slug}`;
const anonKey = () => Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || "";
async function callFunction(ctx: Ctx, slug: string, body: Json) {
  const res = await fetch(fnUrl(slug), { method: "POST", headers: { Authorization: `Bearer ${ctx.token}`, apikey: anonKey(), "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(25_000) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json?.ok !== true) throw new Error(json?.error || `${slug} failed`);
  return json;
}
async function profileIdOf(ctx: Ctx, employeeId: string) {
  const r = await ctx.db.from("employees").select("profile_id").eq("id", employeeId).eq("company_id", ctx.companyId).maybeSingle();
  return r.data?.profile_id || null;
}
async function notify(ctx: Ctx, userIds: string[], title: string, message: string, target_page: string | null = null, target_id: string | null = null) {
  if (!userIds.length) return;
  await ctx.db.from("notifications").insert(userIds.map((user_id) => ({ user_id, title, message, target_page, target_id })));
}

export async function confirmAction(ctx: Ctx, action: unknown): Promise<Result> {
  const L = ctx.lang, db = ctx.db, companyId = ctx.companyId;
  if (!action || typeof action !== "object") return fail(400, t(L, "الإجراء غير صالح.", "Invalid action."));
  const a = action as Record<string, any>;
  try {
    // ---------- employee ----------
    if (a.type === "submit_leave") {
      if (ctx.role !== "employee" || !ctx.employee) return fail(403, t(L, "تقديم الإجازة متاح للموظف فقط.", "Only employees can request leave."));
      if (!validDate(a.start_date) || !validDate(a.end_date) || a.end_date < a.start_date) return fail(400, t(L, "التواريخ غير صحيحة.", "The dates are not valid."));
      const saved = await db.from("leaves").insert({ leave_type: "إجازة سنوية", start_date: a.start_date, end_date: a.end_date, reason: String(a.reason || "").trim().slice(0, 400) || null, company_id: companyId, employee_id: ctx.employee.id, employee_profile_id: ctx.userId, status: "pending" }).select("start_date,end_date,days").single();
      if (saved.error) return fail(400, saved.error.message);
      return ok(t(L, `تم إرسال طلب الإجازة من ${saved.data.start_date} إلى ${saved.data.end_date} (${saved.data.days} يوم عمل)، وهو الآن بانتظار قرار المدير.`, `Your leave request from ${saved.data.start_date} to ${saved.data.end_date} (${saved.data.days} working days) was sent and is waiting for the manager.`));
    }
    if (a.type === "employee_leave_change") {
      if (ctx.role !== "employee" || !ctx.employee || !isUuid(a.request_id)) return fail(403, t(L, "غير مسموح.", "Not allowed."));
      if (a.operation === "delete") {
        const r = await db.from("leaves").delete().eq("id", a.request_id).eq("employee_id", ctx.employee.id).eq("status", "pending").select("start_date,end_date").maybeSingle();
        if (r.error || !r.data) return fail(409, t(L, "الطلب لم يعد معلّقًا.", "That request is no longer pending."));
        return ok(t(L, `تم إلغاء طلب الإجازة من ${r.data.start_date} إلى ${r.data.end_date}.`, `Leave request ${r.data.start_date} → ${r.data.end_date} cancelled.`));
      }
      if (!validDate(a.start_date) || !validDate(a.end_date) || a.end_date < a.start_date) return fail(400, t(L, "التواريخ غير صحيحة.", "The dates are not valid."));
      const r = await db.from("leaves").update({ start_date: a.start_date, end_date: a.end_date, reason: String(a.reason || "").trim().slice(0, 400) || null }).eq("id", a.request_id).eq("employee_id", ctx.employee.id).eq("status", "pending").select("start_date,end_date").maybeSingle();
      if (r.error || !r.data) return fail(409, r.error?.message || t(L, "تعذر تعديل الطلب.", "Could not update the request."));
      return ok(t(L, `تم تعديل الطلب إلى الفترة من ${r.data.start_date} إلى ${r.data.end_date}.`, `Request updated to ${r.data.start_date} → ${r.data.end_date}.`));
    }
    if (a.type === "punch_correction") {
      if (!validDate(a.date) || !String(a.reason || "").trim()) return fail(400, t(L, "البيانات ناقصة.", "Missing details."));
      const mgr = await db.from("profiles").select("id").eq("company_id", companyId).eq("role", "manager");
      const times = [a.check_in_time && `حضور ${a.check_in_time}`, a.check_out_time && `انصراف ${a.check_out_time}`].filter(Boolean).join(" — ");
      await notify(ctx, (mgr.data || []).map((m: any) => m.id), "طلب تصحيح بصمة", `${ctx.userName} يطلب تصحيح بصمة يوم ${a.date}${times ? ` (${times})` : ""}: ${String(a.reason).slice(0, 400)}`, "attendance");
      return ok(t(L, "تم إرسال طلب التصحيح للمدير، وهيوصلك إشعار لما يتراجع.", "Your correction request was sent to the manager."));
    }

    // ---------- manager ----------
    if (a.type === "leave_decision") {
      if (ctx.role !== "manager" || !isUuid(a.leave_id) || !["approved", "rejected"].includes(a.decision)) return fail(403, t(L, "غير مسموح.", "Not allowed."));
      const update: Json = { status: a.decision };
      if (a.decision === "rejected") update.rejection_reason = String(a.rejection_reason || "").trim().slice(0, 240) || null;
      const r = await db.from("leaves").update(update).eq("id", a.leave_id).eq("company_id", companyId).eq("status", "pending").select("id,employees(full_name)").maybeSingle();
      if (r.error || !r.data) return fail(409, t(L, "الطلب اتعالج قبل كده.", "That request was already handled."));
      const who = (r.data as any).employees?.full_name || "";
      return ok(a.decision === "approved" ? t(L, `تمت الموافقة على إجازة ${who}.`, `${who}'s leave approved.`) : t(L, `تم رفض إجازة ${who}.`, `${who}'s leave rejected.`));
    }
    if (a.type !== "manager_action") return fail(400, t(L, "نوع الإجراء غير مدعوم.", "Unsupported action."));
    if (ctx.role !== "manager") return fail(403, t(L, "الإجراءات الإدارية للمدير فقط.", "Manager actions only."));
    const kind = String(a.action || "");
    const emp = async () => { const e = await employeeOf(ctx, a.employee_id); if (!e) throw new Error(t(L, "الموظف غير موجود في شركتك.", "Employee not found in your company.")); return e; };

    if (kind === "employee_create") {
      const full_name = String(a.full_name || "").trim(), email = String(a.email || "").trim().toLowerCase(), phone = String(a.phone || "").trim();
      if (full_name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || phone.length < 7) throw new Error(t(L, "محتاج اسم وبريد صحيح ورقم هاتف.", "Need a name, a valid email and a phone number."));
      const res = await callFunction(ctx, "create-employee", { full_name, email, phone, department: String(a.department || "").slice(0, 100), job_title: String(a.job_title || "").slice(0, 120), salary: nonNeg(a.salary ?? 0, "salary"), join_date: validDate(a.join_date) ? a.join_date : null, can_create_missions: a.can_create_missions === true });
      if (a.leave_balance_days !== undefined) await db.from("employees").update({ leave_balance_days: Math.floor(nonNeg(a.leave_balance_days, "leave")) }).eq("id", res.employee.id);
      return ok(t(L, `تم إنشاء حساب ${full_name}. كلمة المرور المؤقتة ظاهرة مرة واحدة بس.`, `${full_name}'s account was created. The temporary password is shown once.`), { credentials: { name: full_name, email, temporary_password: res.temporary_password, employee_code: res.employee_code } });
    }
    if (kind === "employee_update") {
      const e = await emp(), u: Json = {};
      for (const k of ["full_name", "email", "phone", "department", "job_title", "can_create_missions", "status"]) if (a[k] !== undefined) u[k] = a[k];
      if (a.join_date !== undefined) { if (!validDate(a.join_date)) throw new Error("join_date"); u.join_date = a.join_date; }
      if (a.salary !== undefined) u.salary = nonNeg(a.salary, "salary");
      if (a.leave_balance_days !== undefined) u.leave_balance_days = Math.floor(nonNeg(a.leave_balance_days, "leave"));
      if (!Object.keys(u).length) throw new Error(t(L, "مفيش بيانات للتعديل.", "Nothing to change."));
      const r = await db.from("employees").update(u).eq("id", e.id).eq("company_id", companyId).select("id").maybeSingle();
      if (r.error || !r.data) throw new Error(r.error?.message || "update failed");
      return ok(t(L, `تم تحديث بيانات ${e.full_name}.`, `${e.full_name} updated.`));
    }
    if (kind === "employee_reset_password") {
      const e = await emp(), res = await callFunction(ctx, "reset-employee-password", { employee_id: e.id });
      return ok(t(L, `تم إنشاء كلمة مرور مؤقتة جديدة لـ ${e.full_name}.`, `A new temporary password was created for ${e.full_name}.`), { credentials: { name: e.full_name, email: res.login_email, temporary_password: res.temporary_password, employee_code: e.employee_code } });
    }
    if (kind === "employee_delete") {
      const e = await emp();
      await callFunction(ctx, "delete-employee", { employee_id: e.id });
      return ok(t(L, `تم حذف ${e.full_name} وكل بياناته نهائيًا.`, `${e.full_name} and all their data were permanently deleted.`));
    }
    if (kind === "payroll_upsert") {
      const e = await emp(), month = String(a.month || "");
      if (!validMonth(month)) throw new Error("month");
      const base = Number(e.salary || 0), allowances = nonNeg(a.allowances ?? 0, "allowances"), hours = nonNeg(a.overtime_hours ?? 0, "overtime"), deductions = nonNeg(a.deductions ?? 0, "deductions");
      const overtime = hours * base / 30 / 8 * 1.5;
      const row = { company_id: companyId, employee_id: e.id, month: `${month}-01`, basic_salary: base, allowances, overtime, overtime_hours: hours, deductions, deductions_reason: String(a.deductions_reason || "").trim().slice(0, 300) || null, net_salary: base + allowances + overtime - deductions, status: a.payroll_status === "paid" ? "paid" : "draft" };
      const cur = await db.from("payroll_records").select("id").eq("employee_id", e.id).eq("company_id", companyId).eq("month", `${month}-01`).maybeSingle();
      const r = cur.data?.id ? await db.from("payroll_records").update(row).eq("id", cur.data.id).select("id").maybeSingle() : await db.from("payroll_records").insert(row).select("id").maybeSingle();
      if (r.error || !r.data) throw new Error(r.error?.message || "save failed");
      return ok(t(L, `تم حفظ كشف ${e.full_name} لشهر ${month}: بدلات ${allowances}، إضافي ${overtime.toFixed(2)}، خصم ${deductions}.`, `Saved ${e.full_name}'s ${month} payroll: allowances ${allowances}, overtime ${overtime.toFixed(2)}, deductions ${deductions}.`));
    }
    if (kind === "absence_decision") {
      const e = await emp();
      if (!validDate(a.absence_date)) throw new Error("absence_date");
      const days = nonNeg(a.deduction_days, "deduction_days");
      const r = await db.from("absence_deductions").upsert({ company_id: companyId, employee_id: e.id, absence_date: a.absence_date, notice_approved: false, deduction_days: days, manager_note: String(a.manager_note || "").slice(0, 300) || null, created_by: ctx.userId, updated_at: new Date().toISOString() }, { onConflict: "employee_id,absence_date" }).select("id").maybeSingle();
      if (r.error || !r.data) throw new Error(r.error?.message || "save failed");
      return ok(t(L, `تم تسجيل خصم ${days} يوم على ${e.full_name} عن يوم ${a.absence_date}.`, `Recorded ${days} deduction day(s) for ${e.full_name} on ${a.absence_date}.`));
    }
    if (kind === "attendance_fix") {
      const e = await emp();
      if (!validDate(a.date) || !validTime(a.check_in_time) || (a.check_out_time && !validTime(a.check_out_time))) throw new Error("date/time");
      const checkIn = cairoAt(a.date, a.check_in_time), checkOut = a.check_out_time ? cairoAt(a.date, a.check_out_time) : null;
      if (checkOut && checkOut <= checkIn) throw new Error(t(L, "الانصراف لازم يكون بعد الحضور.", "Check-out must be after check-in."));
      const late = cairoMinutes(checkIn) > 9 * 60 + 30;
      const row: Json = { check_in: checkIn.toISOString(), check_out: checkOut?.toISOString() ?? null, work_hours: checkOut ? Math.round((checkOut.getTime() - checkIn.getTime()) / 36e3) / 100 : null, status: checkOut ? "completed" : late ? "late" : "present" };
      const start = cairoDayStart(a.date).toISOString(), end = cairoDayStart(addDays(a.date, 1)).toISOString();
      const cur = await db.from("attendance").select("id").eq("employee_id", e.id).gte("check_in", start).lt("check_in", end).maybeSingle();
      const r = cur.data?.id ? await db.from("attendance").update(row).eq("id", cur.data.id).select("id").maybeSingle()
        : await db.from("attendance").insert({ ...row, company_id: companyId, employee_id: e.id, employee_profile_id: e.profile_id, source: "manual" }).select("id").maybeSingle();
      if (r.error || !r.data) throw new Error(r.error?.message || "save failed");
      if (e.profile_id) await notify(ctx, [e.profile_id], "تعديل حضور", `المدير سجّل حضورك يوم ${a.date} الساعة ${a.check_in_time}${a.check_out_time ? ` والانصراف ${a.check_out_time}` : ""}.`, "attendance");
      return ok(t(L, `تم ${cur.data?.id ? "تعديل" : "تسجيل"} حضور ${e.full_name} يوم ${a.date} (${a.check_in_time}${a.check_out_time ? ` — ${a.check_out_time}` : ""}).`, `${cur.data?.id ? "Updated" : "Recorded"} ${e.full_name}'s attendance on ${a.date} (${a.check_in_time}${a.check_out_time ? `–${a.check_out_time}` : ""}).`));
    }
    if (kind === "mission_save") {
      const e = await emp(), title = String(a.title || "").trim().slice(0, 160);
      for (const d of [a.start_date, a.end_date]) if (d && !validDate(d)) throw new Error("date");
      if (a.start_date && a.end_date && a.end_date < a.start_date) throw new Error(t(L, "نهاية المأمورية قبل بدايتها.", "End is before start."));
      const row: Json = strip({ company_id: companyId, employee_id: e.id, title: title || undefined, destination: a.destination?.slice?.(0, 200), purpose: a.purpose?.slice?.(0, 500), start_date: a.start_date, end_date: a.end_date, transportation: a.transportation?.slice?.(0, 100), expenses: a.expenses !== undefined ? nonNeg(a.expenses, "expenses") : undefined, status: a.mission_status });
      if (!a.mission_id) Object.assign(row, { title: title || "مأمورية", destination: row.destination || "—", purpose: row.purpose || "—", transportation: row.transportation || "—", status: row.status || "scheduled" });
      const r = a.mission_id ? await db.from("missions").update(row).eq("id", a.mission_id).eq("company_id", companyId).select("id").maybeSingle() : await db.from("missions").insert(row).select("id").maybeSingle();
      if (r.error || !r.data) throw new Error(r.error?.message || "save failed");
      return ok(t(L, `تم ${a.mission_id ? "تعديل" : "إنشاء"} المأمورية لـ ${e.full_name}.`, `Mission ${a.mission_id ? "updated" : "created"} for ${e.full_name}.`));
    }
    if (kind === "mission_approve") {
      if (!isUuid(a.mission_id)) throw new Error("mission_id");
      const m = (await db.from("missions").select("id,title,employee_id,status").eq("id", a.mission_id).eq("company_id", companyId).maybeSingle()).data;
      if (!m || m.status !== "pending_approval") throw new Error(t(L, "المأمورية مش بانتظار اعتماد.", "Mission is not pending approval."));
      const rep = (await db.from("mission_attendance").select("*").eq("mission_id", m.id).order("created_at", { ascending: false }).limit(1).maybeSingle()).data;
      if (!rep) throw new Error(t(L, "مفيش تنفيذ مسجل للمأمورية.", "No check-in report for this mission."));
      const day = cairoYMD(rep.check_in);
      const exists = (await db.from("attendance").select("id").eq("employee_id", m.employee_id).gte("check_in", cairoDayStart(day).toISOString()).lt("check_in", cairoDayStart(addDays(day, 1)).toISOString()).maybeSingle()).data;
      if (!exists) {
        const ins = await db.from("attendance").insert({ company_id: companyId, employee_id: m.employee_id, employee_profile_id: rep.employee_profile_id, check_in: rep.check_in, latitude: rep.latitude, longitude: rep.longitude, accuracy: rep.accuracy, status: cairoMinutes(rep.check_in) > 9 * 60 + 30 ? "late" : "present", source: "mission", mission_id: m.id });
        if (ins.error) throw new Error(ins.error.message);
      }
      const up = await db.from("missions").update({ status: "completed", approved_at: new Date().toISOString(), approved_by: ctx.userId }).eq("id", m.id).select("id").maybeSingle();
      if (up.error || !up.data) throw new Error(up.error?.message || "approve failed");
      if (rep.employee_profile_id) await notify(ctx, [rep.employee_profile_id], "تم اعتماد المأمورية", `تم اعتماد تنفيذ المأمورية «${m.title}» وتسجيل حضورك يوم ${day}.`, "missions", m.id);
      return ok(t(L, `تم اعتماد المأمورية «${m.title}» وتسجيل حضور يوم ${day} (${cairoHM(rep.check_in)}).`, `Mission "${m.title}" approved and attendance recorded for ${day} (${cairoHM(rep.check_in)}).`));
    }
    if (kind === "mission_delete") {
      if (!isUuid(a.mission_id)) throw new Error("mission_id");
      const m = (await db.from("missions").select("id,title,employee_id").eq("id", a.mission_id).eq("company_id", companyId).maybeSingle()).data;
      if (!m) throw new Error(t(L, "المأمورية غير موجودة.", "Mission not found."));
      const photos = ((await db.from("mission_attendance").select("photo_path").eq("mission_id", m.id)).data || []).map((x: any) => x.photo_path).filter(Boolean);
      const r = await db.from("missions").delete().eq("id", m.id).eq("company_id", companyId);
      if (r.error) throw new Error(r.error.message);
      if (photos.length) await db.storage.from("mission-photos").remove(photos);
      const pid = await profileIdOf(ctx, m.employee_id);
      if (pid) await notify(ctx, [pid], "تم حذف مأمورية", `تم حذف المأمورية «${m.title}» بواسطة الإدارة.`, "missions");
      return ok(t(L, `تم حذف المأمورية «${m.title}».`, `Mission "${m.title}" deleted.`));
    }
    if (kind === "task_create") {
      const e = await emp();
      if (a.due_date && !validDate(a.due_date)) throw new Error("due_date");
      const r = await db.from("tasks").insert({ company_id: companyId, employee_id: e.id, employee_profile_id: e.profile_id, title: String(a.title || "").trim().slice(0, 200), description: String(a.description || "").slice(0, 1000) || null, priority: ["low", "medium", "high"].includes(a.priority) ? a.priority : "medium", due_date: a.due_date || null }).select("id").maybeSingle();
      if (r.error || !r.data) throw new Error(r.error?.message || "save failed");
      return ok(t(L, `تم إسناد المهمة «${a.title}» لـ ${e.full_name}.`, `Task "${a.title}" assigned to ${e.full_name}.`));
    }
    if (kind === "notify_employees") {
      let ids: string[] = [];
      if (a.employee_id) { const e = await emp(); if (e.profile_id) ids = [e.profile_id]; }
      else ids = ((await db.from("employees").select("profile_id").eq("company_id", companyId).eq("status", "active")).data || []).map((x: any) => x.profile_id).filter((x: string) => x && x !== ctx.userId);
      if (!ids.length) throw new Error(t(L, "مفيش حد يستلم الإشعار.", "No recipients."));
      await notify(ctx, ids, String(a.message_title).slice(0, 120), String(a.message_body).slice(0, 1000));
      return ok(t(L, `تم إرسال الإشعار لـ ${ids.length} ${ids.length === 1 ? "موظف" : "موظفين"}.`, `Notification sent to ${ids.length} ${ids.length === 1 ? "person" : "people"}.`));
    }
    if (kind === "knowledge_save") {
      const title = String(a.knowledge_title || "").trim().slice(0, 120), content = String(a.knowledge_content || "").trim().slice(0, 1500);
      const audience = a.knowledge_audience === "all_staff" ? "all_staff" : "manager_only";
      if (title.length < 3 || content.length < 5) throw new Error("knowledge");
      const cur = await db.from("assistant_knowledge").select("id").eq("company_id", companyId).eq("title", title).maybeSingle();
      const row = { company_id: companyId, title, content, audience, updated_by: ctx.userId, updated_at: new Date().toISOString() };
      const r = cur.data?.id ? await db.from("assistant_knowledge").update(row).eq("id", cur.data.id).select("id").maybeSingle() : await db.from("assistant_knowledge").insert({ ...row, created_by: ctx.userId }).select("id").maybeSingle();
      if (r.error || !r.data) throw new Error(r.error?.message || "save failed");
      return ok(t(L, `تمام، حفظت «${title}»${audience === "all_staff" ? " ومتاحة لكل الموظفين" : " للمديرين بس"}.`, `Saved "${title}"${audience === "all_staff" ? " for all employees" : " for managers only"}.`));
    }
    return fail(400, t(L, "نوع الإجراء غير مدعوم.", "Unsupported action."));
  } catch (e) {
    return fail(400, e instanceof Error ? e.message : String(e));
  }
}
