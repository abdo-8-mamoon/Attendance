// Milo — shared types, constants and helpers.
export type Role = "manager" | "employee";
export type Lang = "ar" | "en";
export type Json = Record<string, unknown>;

export interface Ctx {
  db: any;
  role: Role;
  companyId: string;
  userId: string;
  token: string;
  lang: Lang;
  userName: string;
  isDelegate: boolean;
  employee: { id: string; full_name: string; employee_code?: string; profile_id?: string } | null;
}

export const SITE_ORIGIN = "https://abdo-8-mamoon.github.io";
export const ALLOWED_ORIGINS = new Set([SITE_ORIGIN, "http://localhost:3000", "http://127.0.0.1:3000"]);
export const MODEL = "gpt-4o-mini";
export const TZ = "Africa/Cairo";

export const HR_RULES: Record<Lang, string> = {
  ar: [
    "الدوام: الأحد إلى الخميس، 09:00 إلى 17:00 بتوقيت القاهرة (8 ساعات). الجمعة والسبت إجازة أسبوعية.",
    "سماح التأخير 30 دقيقة. الحضور بعد 09:30 وقبل 10:00 = خصم أجر ساعة. الحضور من 10:00 أو بعدها = خصم نصف يوم. لا يجتمع الخصمان في نفس اليوم.",
    "أجر الساعة = الراتب الأساسي ÷ 30 ÷ 8. أجر ساعة الإضافي = أجر الساعة × 1.5. أجر اليوم = الراتب ÷ 30.",
    "غياب اليوم لا يُحسب قبل نهاية الدوام 17:00. الغياب يستهلك رصيد الإجازات أولًا؛ بعد نفاد الرصيد يحدد المدير أيام الخصم.",
    "الإجازة المعتمدة التي تتجاوز الرصيد تُخصم يومًا عاديًا. رصيد الإجازات يحدده المدير لكل موظف.",
  ].join(" "),
  en: [
    "Working days: Sunday to Thursday, 09:00–17:00 Cairo time (8 hours). Friday and Saturday are weekly days off.",
    "Late grace is 30 minutes. Arriving after 09:30 and before 10:00 deducts one hour's pay. Arriving at 10:00 or later deducts half a day. The two never stack on the same day.",
    "Hourly rate = basic salary ÷ 30 ÷ 8. Overtime hour = hourly rate × 1.5. Daily rate = salary ÷ 30.",
    "An absence is not counted before the 17:00 end of day. Absences use the leave balance first; once it runs out, the manager decides the deduction days.",
    "Approved leave beyond the balance is deducted as a normal day. Each employee's leave balance is set by the manager.",
  ].join(" "),
};

export const PAGES: Record<Role, string[]> = {
  employee: ["dashboard", "attendance", "leaves", "missions", "payroll", "directory", "rules", "profile"],
  manager: ["dashboard", "employees", "attendance", "leaves", "missions", "payroll", "analytics", "reports", "rules", "directory", "profile"],
};

export function corsHeaders(origin: string): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.has(origin) ? origin : SITE_ORIGIN,
    "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

export function jsonResponse(status: number, payload: unknown, origin: string): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export const t = (lang: Lang, ar: string, en: string) => (lang === "en" ? en : ar);
export const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

export function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value;
}
export const validMonth = (v: unknown): v is string => typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
export const validTime = (v: unknown): v is string => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

export function addDays(ymd: string, n: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function cairoYMD(d: Date | string = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(d));
}
export function cairoHM(d: Date | string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(d));
}
export function cairoMinutes(d: Date | string): number {
  const [h, m] = cairoHM(d).split(":").map(Number);
  return h * 60 + m;
}
export const cairoToday = () => cairoYMD(new Date());
export const weekdayOf = (ymd: string) => new Date(`${ymd}T12:00:00Z`).getUTCDay();

/** UTC instant of 00:00 Cairo time on `ymd` (handles DST). */
export function cairoDayStart(ymd: string): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  let instant = Date.UTC(y, m - 1, d);
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  for (let i = 0; i < 3; i++) {
    const p = Object.fromEntries(fmt.formatToParts(new Date(instant)).map((x) => [x.type, x.value]));
    const seen = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute));
    const delta = Date.UTC(y, m - 1, d) - seen;
    if (!delta) break;
    instant += delta;
  }
  return new Date(instant);
}
/** UTC instant of `hm` (HH:MM) Cairo time on `ymd`. */
export function cairoAt(ymd: string, hm: string): Date {
  const [h, m] = hm.split(":").map(Number);
  return new Date(cairoDayStart(ymd).getTime() + (h * 60 + m) * 60_000);
}

export const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

// ---------- rate limiting (per edge isolate) ----------
const RATE = new Map<string, { start: number; count: number }>();
export function rateLimited(key: string, max: number): boolean {
  const now = Date.now(), s = RATE.get(key);
  if (!s || now - s.start >= 60_000) { RATE.set(key, { start: now, count: 1 }); return false; }
  s.count += 1;
  return s.count > max;
}

// ---------- fuzzy Arabic / English name matching ----------
export function normalizeName(value: unknown): string {
  return String(value ?? "").normalize("NFKD").replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .toLowerCase().replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
    .replace(/ؤ/g, "و").replace(/ئ/g, "ي").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}
const AR_LATIN: Record<string, string> = { ا: "a", ب: "b", ت: "t", ث: "th", ج: "g", ح: "h", خ: "kh", د: "d", ذ: "dh", ر: "r", ز: "z", س: "s", ش: "sh", ص: "s", ض: "d", ط: "t", ظ: "z", ع: "a", غ: "gh", ف: "f", ق: "q", ك: "k", ل: "l", م: "m", ن: "n", ه: "h", و: "w", ي: "y", ء: "" };
export function arabicToLatin(value: string): string {
  return normalizeName(value).replace(/[\u0600-\u06FF]/g, (c) => AR_LATIN[c] ?? "");
}
function tokenForms(token: string): { full: Set<string>; skel: Set<string> } {
  const full = new Set<string>(), skel = new Set<string>();
  for (const form of [token, arabicToLatin(token)]) {
    if (!form) continue;
    const c = form.replace(/ou|oo/g, "u").replace(/ee/g, "i").replace(/(.)\1+/g, "$1").replace(/ph/g, "f").replace(/[cq]/g, "k").replace(/x/g, "ks");
    if (c.length >= 2) full.add(c);
    // consonant skeleton: "u" behaves like Arabic و (kept as w) so Mahmoud ≠ Mohamed; other vowels drop
    let k = c.replace(/u/g, "w").replace(/[aeioy]/g, "");
    if (k.length > 2 && k.endsWith("h")) k = k.slice(0, -1);   // ة / final h
    if (k.length >= 1) skel.add(k);
  }
  return { full, skel };
}
// Arabic definite article "ال" and Latin "el/al" carry no identity: "السيد" ≈ "El sayed" ≈ "Elsayed".
const stripArticle = (w: string) => /^ال[\u0600-\u06FF]{2,}$/.test(w) ? w.slice(2) : /^(el|al)[a-z]{3,}$/.test(w) ? w.slice(2) : w;
const tokensOf = (v: unknown) => normalizeName(v).split(/\s+/).filter((x) => x.length >= 2 && x !== "el" && x !== "al" && x !== "ال").map(stripArticle).map(tokenForms);
/** Rank staff by how well their name or code matches `query` (Arabic/English, loose spelling). */
export function matchEmployees<T extends { full_name?: string | null; employee_code?: string | null }>(query: string, staff: T[]): Array<T & { match: number }> {
  const q = normalizeName(query);
  if (!q) return staff.map((s) => ({ ...s, match: 0 }));
  const qTokens = tokensOf(q);
  return staff.map((s) => {
    const name = normalizeName(s.full_name), code = normalizeName(s.employee_code);
    if (code && (q === code || q.includes(code))) return { ...s, match: 1 };
    if (name && (name === q || name.includes(q) && q.length >= 3)) return { ...s, match: 1 };
    const nameJoined = name.replace(/\s+/g, ""), qJoined = q.replace(/\s+/g, "");
    if (qJoined.length >= 4 && nameJoined.includes(qJoined)) return { ...s, match: 1 };
    const nTokens = tokensOf(s.full_name);
    if (!nTokens.length || !qTokens.length) return { ...s, match: 0 };
    const perQuery = qTokens.map((qt) => Math.max(0, ...nTokens.map((nt) =>
      [...qt.full].some((k) => nt.full.has(k)) ? 1 : [...qt.skel].some((k) => nt.skel.has(k)) ? 0.8 : 0)));
    const score = perQuery.reduce((a, b) => a + b, 0) / qTokens.length;
    return { ...s, match: Math.min(1, score) };
  }).filter((s) => s.match >= 0.5).sort((a, b) => b.match - a.match);
}

export function clipJson(value: unknown, max = 14000): string {
  const s = JSON.stringify(value);
  return s.length <= max ? s : s.slice(0, max) + '…"(truncated — ask for a narrower range or a specific employee)"';
}
