// /api/hf (admin only): a thin proxy to the Higgsfield API so the key never reaches the browser.
//   POST ?action=submit  {model, input}  -> {request_id, status_url, ...}
//   GET  ?action=status&id=<request_id>   -> {status, images[], video, error}
//   GET  ?action=file&url=<result url>    -> the file itself (for the AI portrait preview)
// Keys (Netlify env): HF_API_KEY_ID, HF_API_KEY_SECRET
import { fail, isAdmin, json } from "./_lib.mjs";
import { addHiggsfieldSpend } from "./usage.mjs";

const API = "https://api.higgsfield.ai";
// Only the models the character pipeline uses.
const MODELS = new Set([
  "bytedance/seedream/v5.0/pro/edit",
  "bytedance/seedream/v5.0/pro/text-to-image",
  "bytedance/seedance-2.5/image-to-video",
]);

export default async (req) => {
  if (!isAdmin(req)) return fail("wrong password", 401);
  // Accepts the two values separately, or one combined "KEY_ID:KEY_SECRET" (pasted spaces/quotes are ignored).
  const clean = (v) => String(v || "").trim().replace(/^["']|["']$/g, "").trim();
  let id = clean(process.env.HF_API_KEY_ID), secret = clean(process.env.HF_API_KEY_SECRET);
  const combined = clean(process.env.HF_KEY) || (id.includes(":") ? id : "");
  const cred = combined || (id && secret ? `${id}:${secret}` : "");
  if (!cred) return fail("חסר מפתח Higgsfield (HF_API_KEY_ID / HF_API_KEY_SECRET ב-Netlify)", 500);
  const auth = { Authorization: `Key ${cred}`, "Content-Type": "application/json" };
  const q = new URL(req.url).searchParams;
  try {
    if (q.get("action") === "status") {
      const rid = q.get("id");
      if (!/^[0-9a-f-]{20,}$/i.test(rid || "")) return fail("bad id");
      const r = await fetch(`${API}/requests/${rid}/status`, { headers: auth });
      return json(await r.json().catch(() => ({ error: `status ${r.status}` })), r.ok ? 200 : 502);
    }
    if (q.get("action") === "file") {
      // Results live on Higgsfield's CDN; the browser cannot read them directly (CORS), so we pass them through.
      const url = q.get("url") || "";
      if (!/^https:\/\//.test(url)) return fail("bad url");
      const r = await fetch(url);
      if (!r.ok) return fail(`download ${r.status}`, 502);
      return new Response(await r.arrayBuffer(), { headers: { "content-type": r.headers.get("content-type") || "image/jpeg" } });
    }
    if (req.method !== "POST" || q.get("action") !== "submit") return fail("unknown action");
    const { model, input } = await req.json();
    if (!MODELS.has(model)) return fail("model not allowed");
    const r = await fetch(`${API}/${model}`, { method: "POST", headers: auth, body: JSON.stringify(input || {}) });
    const text = await r.text();
    if (!r.ok) return fail(`Higgsfield ${r.status}: ${text.slice(0, 300)}`, 502);
    // record what it cost, for the credits screen (Higgsfield's own estimate for the same input)
    try {
      const e = await fetch(`${API}/estimate/${model}`, { method: "POST", headers: auth, body: JSON.stringify(input || {}) });
      if (e.ok) await addHiggsfieldSpend((await e.json()).usd, model.split("/").slice(-2).join(" "));
    } catch (_) {}
    return new Response(text, { headers: { "content-type": "application/json" } });
  } catch (e) {
    return fail(String(e.message || e), 500);
  }
};
