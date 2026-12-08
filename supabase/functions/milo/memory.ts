// Conversation memory, stored per user in public.assistant_conversations (RLS: own row only).
import { Ctx, Lang } from "./shared.ts";

export type Msg = { role: "user" | "assistant"; content: string; at: string; note?: string };
export type Memory = { messages: Msg[]; summary: string; language: Lang | null };

const KEEP = 40;          // messages kept verbatim
const KEEP_AFTER = 24;    // after compaction

export async function loadMemory(ctx: Ctx): Promise<Memory> {
  const r = await ctx.db.from("assistant_conversations").select("messages,summary,language").eq("user_id", ctx.userId).maybeSingle();
  const row = r.data || {};
  const messages = Array.isArray(row.messages) ? row.messages.filter((m: any) => (m?.role === "user" || m?.role === "assistant") && typeof m.content === "string") : [];
  return { messages, summary: typeof row.summary === "string" ? row.summary : "", language: row.language === "en" || row.language === "ar" ? row.language : null };
}

export async function saveMemory(ctx: Ctx, mem: Memory): Promise<void> {
  await ctx.db.from("assistant_conversations").upsert({
    user_id: ctx.userId, messages: mem.messages.slice(-KEEP * 2), summary: mem.summary.slice(0, 6000),
    language: mem.language, updated_at: new Date().toISOString(),
  }, { onConflict: "user_id" });
}

async function summarize(previous: string, msgs: Msg[], openAiKey: string, model: string): Promise<string> {
  if (!msgs.length) return previous;
  const transcript = msgs.map((m) => `${m.role === "user" ? "User" : "Milo"} (${m.at.slice(0, 10)}): ${m.content.slice(0, 800)}`).join("\n");
  try {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${openAiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model, temperature: 0.2, max_tokens: 500,
        messages: [
          { role: "system", content: "You maintain the long-term memory of an HR assistant called Milo about ONE user. Merge the previous memory with the new conversation into a compact bullet list (max ~150 words): the user's preferences, recurring topics, open requests, decisions, and facts they told Milo. Keep dates. NEVER store any numbers, counts, balances, salaries, totals, dates of attendance or other data answers — those are always re-read from the system and old values cause wrong answers. Write people's names exactly as written in the conversation (keep Latin names in Latin letters). Write in the same language as the conversation." },
          { role: "user", content: `Previous memory:\n${previous || "(none)"}\n\nNew conversation:\n${transcript}` },
        ],
      }),
      signal: AbortSignal.timeout(25_000),
    });
    const j = await res.json();
    const text = j?.choices?.[0]?.message?.content;
    return typeof text === "string" && text.trim() ? text.trim().slice(0, 3000) : previous;
  } catch { return previous; }
}

/** Fold old messages into the summary when the verbatim log grows too long. */
export async function compactIfNeeded(mem: Memory, openAiKey: string, model: string): Promise<void> {
  if (mem.messages.length <= KEEP) return;
  const old = mem.messages.slice(0, mem.messages.length - KEEP_AFTER);
  mem.summary = await summarize(mem.summary, old, openAiKey, model);
  mem.messages = mem.messages.slice(-KEEP_AFTER);
}

/** "New chat": clear the visible log but keep what was learned. */
export async function foldAll(mem: Memory, openAiKey: string, model: string): Promise<void> {
  mem.summary = await summarize(mem.summary, mem.messages, openAiKey, model);
  mem.messages = [];
}
