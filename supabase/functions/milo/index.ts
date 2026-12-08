// Milo — the AI assistant of Milestones Group HR.
// One endpoint, several modes: init | chat | confirm | language | reset | transcribe.
// Security model: every database call uses the signed-in user's JWT, so row-level security
// limits an employee to their own data and gives a manager their company. Changes are only
// executed after the user confirms a card (mode "confirm").
import { createClient } from "npm:@supabase/supabase-js@2";
import { confirmAction } from "./actions.ts";
import { runAgent } from "./agent.ts";
import { compactIfNeeded, foldAll, loadMemory, Memory, saveMemory } from "./memory.ts";
import { ALLOWED_ORIGINS, Ctx, jsonResponse, Lang, MODEL, rateLimited, Role, t } from "./shared.ts";

// ---------------- voice → text ----------------
const EXT: Record<string, string> = { "audio/webm": "webm", "audio/ogg": "ogg", "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/aac": "m4a", "audio/mpeg": "mp3", "audio/wav": "wav", "audio/x-wav": "wav" };
async function transcribe(b64: string, mime: string, lang: Lang, key: string): Promise<string> {
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  if (bin.length < 1200) throw new Error("empty");
  if (bin.length > 5 * 1024 * 1024) throw new Error("too_long");
  const base = mime.split(";")[0].trim().toLowerCase();
  const prompt = lang === "en" ? "HR assistant: attendance, leave, payroll, missions, salary, deduction." : "مساعد موارد بشرية: حضور، انصراف، إجازة، رصيد، مرتب، خصم، مأمورية، تأخير، كشف الراتب.";
  for (const model of ["gpt-4o-mini-transcribe", "whisper-1"]) {
    const form = new FormData();
    form.append("file", new Blob([bin], { type: base || "audio/webm" }), `voice.${EXT[base] || "webm"}`);
    form.append("model", model);
    form.append("language", lang);
    form.append("prompt", prompt);
    const res = await fetch("https://api.openai.com/v1/audio/transcriptions", { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form, signal: AbortSignal.timeout(40_000) });
    if (res.ok) return String((await res.json())?.text || "").trim();
    if (res.status === 401 || res.status === 429) throw new Error(`openai_${res.status}`);
  }
  throw new Error("transcribe_failed");
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") || "";
  if (origin && !ALLOWED_ORIGINS.has(origin)) return jsonResponse(403, { error: "Origin not allowed" }, origin);
  if (req.method === "OPTIONS") return jsonResponse(200, { ok: true }, origin);
  if (req.method !== "POST") return jsonResponse(405, { error: "POST only" }, origin);
  if (Number(req.headers.get("content-length") || 0) > 7_500_000) return jsonResponse(413, { error: "Too large" }, origin);

  const authHeader = req.headers.get("Authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "");
  const url = Deno.env.get("SUPABASE_URL"), anon = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  const key = Deno.env.get("OPENAI_API_KEY") || "";
  if (!token || !url || !anon) return jsonResponse(401, { error: "سجّل الدخول أولًا. / Please sign in." }, origin);

  let body: Record<string, any>;
  try { body = await req.json(); } catch { return jsonResponse(400, { error: "Bad request" }, origin); }
  const bodyLang: Lang | null = body.lang === "en" || body.lang === "ar" ? body.lang : null;

  const db: any = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: authHeader } } });
  const { data: authData } = await db.auth.getUser(token);
  const user = authData?.user;
  if (!user) return jsonResponse(401, { error: "انتهت الجلسة، سجّل الدخول تاني. / Session expired." }, origin);
  const [roleR, companyR, profR, empR] = await Promise.all([
    db.rpc("current_user_role"), db.rpc("current_company_id"),
    db.from("profiles").select("full_name").eq("id", user.id).maybeSingle(),
    db.from("employees").select("id,full_name,employee_code,profile_id,can_create_missions,status").eq("profile_id", user.id).maybeSingle(),
  ]);
  const role = roleR.data as Role, companyId = companyR.data as string;
  if (!companyId || !["manager", "employee"].includes(role)) return jsonResponse(403, { error: "No access" }, origin);

  const ctx: Ctx = {
    db, role, companyId, userId: user.id, token, lang: bodyLang || "ar",
    userName: empR.data?.full_name || profR.data?.full_name || "", isDelegate: !!empR.data?.can_create_missions,
    employee: empR.data && empR.data.status === "active" ? empR.data : null,
  };
  const mode = String(body.mode || "chat");
  const mem = await loadMemory(ctx);
  if (!bodyLang && mem.language) ctx.lang = mem.language;

  try {
    if (mode === "init") {
      return jsonResponse(200, { language: mem.language, name: ctx.userName, role, messages: mem.messages.slice(-30).map((m) => ({ role: m.role, content: m.content })) }, origin);
    }
    if (mode === "language") {
      if (!bodyLang) return jsonResponse(400, { error: "lang" }, origin);
      mem.language = bodyLang;
      await saveMemory(ctx, mem);
      return jsonResponse(200, { ok: true, language: bodyLang }, origin);
    }
    if (mode === "reset") {
      if (key && mem.messages.length) await foldAll(mem, key, MODEL); else mem.messages = [];
      await saveMemory(ctx, mem);
      return jsonResponse(200, { ok: true }, origin);
    }
    if (mode === "transcribe") {
      if (!key) return jsonResponse(503, { error: "no_key" }, origin);
      if (rateLimited(`v:${user.id}`, 12)) return jsonResponse(429, { error: t(ctx.lang, "استنى دقيقة وجرّب تاني.", "Please wait a minute.") }, origin);
      if (typeof body.audio !== "string") return jsonResponse(400, { error: "audio" }, origin);
      try {
        const text = await transcribe(body.audio, String(body.mime || "audio/webm"), ctx.lang, key);
        return jsonResponse(200, { text }, origin);
      } catch (e) {
        const m = e instanceof Error ? e.message : "";
        return jsonResponse(m === "empty" ? 400 : 502, { error: m === "empty" ? t(ctx.lang, "التسجيل قصير أو مفيهوش صوت.", "The recording is empty.") : m === "too_long" ? t(ctx.lang, "التسجيل طويل، خليه أقل من دقيقتين.", "Keep it under two minutes.") : "transcribe_failed" }, origin);
      }
    }
    if (mode === "confirm") {
      const result = await confirmAction(ctx, body.action);
      const answer = (result.payload as any).answer;
      if (result.status === 200 && answer) {
        mem.messages.push({ role: "assistant", content: answer, at: new Date().toISOString() });
        await saveMemory(ctx, mem);
      }
      return jsonResponse(result.status, result.payload, origin);
    }

    // ---- chat ----
    const message = typeof body.message === "string" ? body.message.trim().slice(0, 2000) : "";
    if (!message) return jsonResponse(400, { error: t(ctx.lang, "اكتب سؤالك الأول.", "Type your question first.") }, origin);
    if (!key) return jsonResponse(503, { error: t(ctx.lang, "Milo لسه مش متوصل بالذكاء الاصطناعي.", "Milo is not connected to the AI service yet.") }, origin);
    if (rateLimited(`c:${user.id}`, 20)) return jsonResponse(429, { error: t(ctx.lang, "رسايل كتير ورا بعض، استنى دقيقة.", "Too many messages — wait a minute.") }, origin);
    if (bodyLang && mem.language !== bodyLang) mem.language = bodyLang;

    const out = await runAgent(ctx, mem, message, key);
    const at = new Date().toISOString();
    const note = out.proposal ? `[card shown, waiting for confirmation: ${JSON.stringify(out.proposal).slice(0, 600)}]` : undefined;
    mem.messages.push({ role: "user", content: message, at }, { role: "assistant", content: out.answer, at, ...(note ? { note } : {}) });
    await compactIfNeeded(mem, key, MODEL);
    await saveMemory(ctx, mem);
    return jsonResponse(200, out, origin);
  } catch (e: any) {
    console.error("milo error", e?.message || e);
    const busy = e?.status === 429;
    return jsonResponse(busy ? 429 : 502, { error: busy ? t(ctx.lang, "الخدمة عليها ضغط دلوقتي، جرّب كمان شوية.", "The AI service is busy, try again shortly.") : t(ctx.lang, "حصلت مشكلة في الاتصال، جرّب تاني.", "Connection problem, please try again.") }, origin);
  }
});
