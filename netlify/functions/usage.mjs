// /api/usage (admin only): credits left in every service the characters use, and what it costs per month.
//   GET                              -> {services:[...], month:{...}, alerts:[...]}
//   POST ?action=snapshot {id, ...}   -> save what the service's own billing page shows now
//
// Where an API gives the number (ElevenLabs) it is read live. For the rest, the admin copies
// the number from the service's billing page ("snapshot"), and this function subtracts what was
// used since then, counted from the conversation reports the agent sends to /api/log.
import { getStore } from "@netlify/blobs";
import { characters, fail, isAdmin, json, settings } from "./_lib.mjs";

const logs = () => getStore({ name: "conversation-logs", consistency: "strong" });

// What we know about each plan. Prices in USD. Edited from the admin screen through snapshots.
const DEFAULTS = {
  lemonslice: {
    name: "LemonSlice (הפנים של הדמויות)", plan: "Creator", price: 40, quota: 5400, unit: "קרדיטים",
    left: 770, as_of: "2026-12-21T14:40:00Z", renew_day: 20, per_face_min: 24.6, overage: false, overage_per_min: 0.19,
    url: "https://lemonslice.com/billing",
  },
  elevenlabs: {
    name: "ElevenLabs (זיהוי דיבור וקולות)", plan: "Creator", price: 22, quota: 131000, unit: "קרדיטים",
    url: "https://elevenlabs.io/app/subscription",
  },
  cartesia: {
    name: "Cartesia (הקול של דוידי)", plan: "Pro", price: 5, quota: 119000, unit: "קרדיטים",
    left: 113050, as_of: "2026-12-21T14:40:00Z", renew_day: 21, per_voice_min: 450, url: "https://play.cartesia.ai/settings/subscription",
  },
  openai: {
    name: "OpenAI (המוח של הדמויות)", plan: "תשלום לפי שימוש", price: 0, unit: "$",
    left: 9.89, as_of: "2026-12-21T14:40:00Z", per_min: 0.03, auto_reload: true, reload_note: "כשהיתרה יורדת ל-$5 נטען אוטומטית ל-$10",
    url: "https://platform.openai.com/settings/organization/billing/overview",
  },
  higgsfield: {
    name: "Higgsfield API (יצירת תמונות וסרטוני גוף מלא)", plan: "תשלום לפי שימוש", price: 0, unit: "$",
    left: 0.59, as_of: "2026-12-21T14:40:00Z", url: "https://open.higgsfield.ai/billing",
  },
  livekit: {
    name: "LiveKit (חדר השיחה והשרת)", plan: "Ship", price: 50, quota: 5000, unit: "דקות",
    krisp_quota: 1000, agent_over: 0.01, krisp_over: 0.0012, plan_from: "2026-12-22", used_agent: 59, used_krisp: 63, as_of: "2026-12-21T14:40:00Z", next_plan: "Ship", next_price: 50, url: "https://cloud.livekit.io/projects/p_288uq052600/settings/billing",
  },
  claude: {
    name: "Claude (הבדיקה היומית ותחזוקת המערכת)", plan: "Pro, בחשבון נפרד", price: 20, unit: "",
    url: "https://claude.ai/settings/billing",
  },
  netlify: {
    name: "Netlify (האתר)", plan: "Personal", price: 9, quota: 1000, unit: "קרדיטים", left: 370, as_of: "2026-12-21T15:00:00Z",
    renew_day: 20, per_deploy: 15, url: "https://app.netlify.com/teams/lital-zelivansky/billing/general",
  },
};

// What was actually charged so far, from each service's invoices (checked 21.12.2026).
// The subscriptions here are also the first month of the running cost.
const SPENT = [
  { date: "2026-12-20", what: "LemonSlice: מנוי Creator, חודש ראשון", usd: 40 },
  { date: "2026-12-20", what: "ElevenLabs: מנוי Creator, חודש ראשון (בהנחה)", usd: 11 },
  { date: "2026-12-20", what: "Netlify: מנוי Personal", usd: 9 },
  { date: "2026-12-20", what: "Higgsfield API: טעינת יתרה (תמונות וסרטוני גוף מלא)", usd: 15 },
  { date: "2026-12-21", what: "Cartesia: מנוי Pro (הקול של דוידי)", usd: 5 },
  { date: "2026-12-21", what: "OpenAI: שתי טעינות של $5", usd: 10.01 },
  { date: "2026-12-21", what: "Higgsfield API: טעינה נוספת", usd: 25 },
  { date: "2026-12-21", what: "LemonSlice: שדרוג ל-Professional, ההפרש לחודש הנוכחי (בערך)", usd: 60 },
  { date: "2026-12-13", what: "Higgsfield (האתר, תוכנית Ultra): פיילוט אמנון וסרטוני הגוף המלא, כ-2,100 קרדיטים (הערכה)", usd: 95 },
  { date: "2026-12-21", what: "Claude: כשבוע עבודה אינטנסיבית על הפרויקט, חלק יחסי מהמנוי (הערכה)", usd: 50 },
];

export async function getBilling() {
  const saved = (await settings().get("billing", { type: "json" })) || {};
  const out = {};
  for (const [id, d] of Object.entries(DEFAULTS)) out[id] = { ...d, ...(saved[id] || {}) };
  return out;
}

// Money the Higgsfield proxy spent, recorded by hf.mjs from Higgsfield's own estimate.
export async function addHiggsfieldSpend(usd, what) {
  const n = Number(usd);
  if (!Number.isFinite(n) || n <= 0) return;
  const s = settings();
  const list = (await s.get("hf_spend", { type: "json" })) || [];
  list.push({ at: new Date().toISOString(), usd: n, what: String(what || "").slice(0, 80) });
  await s.setJSON("hf_spend", list.slice(-2000));
}

// The last renewal on or before now, for a plan that renews on day `day` of the month.
function lastRenewal(day, now = new Date()) {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), Math.min(day, 28)));
  if (d > now) d.setUTCMonth(d.getUTCMonth() - 1);
  return d;
}
function nextRenewal(day, now = new Date()) {
  const d = lastRenewal(day, now);
  d.setUTCMonth(d.getUTCMonth() + 1);
  return d;
}

async function readReports(sinceIso) {
  const store = logs();
  const { blobs } = await store.list();
  const keys = blobs.map((b) => b.key).filter((k) => k >= sinceIso).sort();
  const items = await Promise.all(keys.map((k) => store.get(k, { type: "json" }).catch(() => null)));
  return items.filter(Boolean).map((x) => {
    const sec = Number(x.duration) || 0;
    const ch = String(x.character || "");
    const ids = ch.startsWith("panel:") ? ch.slice(6).split("+") : [ch];
    return { at: x.received_at || "", sec, ids, panel: ch.startsWith("panel:") };
  });
}

function sum(reports, since, cartesiaIds) {
  let minutes = 0, faceMin = 0, agentMin = 0, voiceMin = 0, n = 0;
  for (const r of reports) {
    if (r.at < since) continue;
    const m = r.sec / 60;
    n += 1;
    minutes += m;
    faceMin += m * (r.panel ? 2 : 1);
    agentMin += Math.ceil(m || 0);
    // in a panel only one character speaks at a time, so half the time is the Cartesia voice
    const c = r.ids.filter((id) => cartesiaIds.has(id)).length;
    voiceMin += r.panel ? (m * c) / 2 : c ? m : 0;
  }
  return { n, minutes, faceMin, agentMin, voiceMin };
}

async function elevenLive() {
  const key = process.env.ELEVEN_API_KEY;
  if (!key) return { error: "חסר מפתח" };
  try {
    const r = await fetch("https://api.elevenlabs.io/v1/user/subscription", { headers: { "xi-api-key": key } });
    if (!r.ok) return { error: `ElevenLabs ${r.status}` };
    const s = await r.json();
    return {
      used: s.character_count, quota: s.character_limit, tier: s.tier,
      reset: s.next_character_count_reset_unix ? new Date(s.next_character_count_reset_unix * 1000).toISOString() : null,
    };
  } catch (e) {
    return { error: String(e.message || e) };
  }
}

const level = (pct) => (pct <= 10 ? "red" : pct <= 25 ? "amber" : "green");

export default async (req) => {
  if (!isAdmin(req)) return fail("wrong password", 401);
  const q = new URL(req.url).searchParams;

  if (req.method === "POST" && q.get("action") === "snapshot") {
    let body = await req.json().catch(() => ({}));
    const id = String(body.id || "");
    if (!DEFAULTS[id]) return fail("unknown service");
    if (id === "livekit" && body.left !== undefined && body.left !== "") {
      // for LiveKit the admin copies the Krisp minutes used ("Krisp background minutes")
      body = { ...body, used_krisp: body.left };
      delete body.left;
    }
    const allowed = ["used_krisp", "used_agent", "left", "quota", "plan", "price", "renew_day", "overage", "auto_reload"];
    const s = settings();
    const saved = (await s.get("billing", { type: "json" })) || {};
    const next = { ...(saved[id] || {}) };
    for (const k of allowed) {
      if (body[k] === undefined || body[k] === "") continue;
      next[k] = ["plan"].includes(k) ? String(body[k]).slice(0, 40) : typeof body[k] === "boolean" ? body[k] : Number(body[k]);
      if (typeof next[k] === "number" && !Number.isFinite(next[k])) return fail(`ערך לא תקין: ${k}`);
    }
    if (["left", "used_krisp", "used_agent"].some((k) => body[k] !== undefined && body[k] !== "")) next.as_of = new Date().toISOString();
    saved[id] = next;
    await s.setJSON("billing", saved);
    return json({ ok: true });
  }

  const now = new Date();
  const b = await getBilling();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const earliest = [monthStart, b.lemonslice.as_of, b.cartesia.as_of, b.openai.as_of, b.higgsfield.as_of].sort()[0];
  const all = await (async () => { try { return await characters().list(); } catch { return { blobs: [] }; } })();
  const chars = await Promise.all(all.blobs.map((x) => characters().get(x.key, { type: "json" })));
  const cartesiaIds = new Set(chars.filter((c) => c && c.voice_provider === "cartesia").map((c) => c.id));
  const reports = await readReports(earliest);
  const month = sum(reports, monthStart, cartesiaIds);
  const daysIn = (now - new Date(monthStart)) / 86400000;
  const services = [];
  const alerts = [];

  // LemonSlice: credits left = snapshot (or full quota after a renewal) minus face minutes since
  {
    const d = b.lemonslice;
    const renewed = lastRenewal(d.renew_day, now).toISOString();
    const base = d.as_of >= renewed ? { left: d.left, since: d.as_of } : { left: d.quota, since: renewed };
    const used = sum(reports, base.since, cartesiaIds).faceMin * d.per_face_min;
    const left = Math.max(0, base.left - used);
    const pct = (left / d.quota) * 100;
    const minutes = left / d.per_face_min;
    services.push({
      id: "lemonslice", ...pick(d), left: Math.round(left), pct, level: d.overage ? "green" : level(pct),
      detail: `נשארו בערך ${Math.round(minutes)} דקות של פנים (שיחה עם שתי דמויות שורפת כפול). מתחדש ב-${fmt(nextRenewal(d.renew_day, now))}.`,
      warn: d.overage ? "" : "חיוב על שימוש עודף כבוי: כשהקרדיטים נגמרים, הפנים לא עולות.",
      estimated: true, as_of: base.since,
    });
    if (!d.overage && pct <= 25) alerts.push({ id: "lemonslice", level: level(pct), text: `LemonSlice: נשארו בערך ${Math.round(minutes)} דקות של פנים` });
  }

  // ElevenLabs: live
  {
    const d = b.elevenlabs;
    const live = await elevenLive();
    if (live.error) {
      services.push({ id: "elevenlabs", ...pick(d), level: "amber", detail: `לא הצלחתי לקרוא את היתרה (${live.error}). בודקים בעמוד החשבון.` });
    } else {
      const left = Math.max(0, live.quota - live.used);
      const pct = (left / live.quota) * 100;
      services.push({
        id: "elevenlabs", ...pick(d), quota: live.quota, left, pct, level: level(pct), live: true,
        detail: `נוצלו ${live.used.toLocaleString("en")} מתוך ${live.quota.toLocaleString("en")}.${live.reset ? ` מתחדש ב-${fmt(new Date(live.reset))}.` : ""}`,
      });
      if (pct <= 25) alerts.push({ id: "elevenlabs", level: level(pct), text: `ElevenLabs: נשארו ${Math.round(pct)}% מהקרדיטים` });
    }
  }

  // Cartesia: only the cloned Davidi voice uses it
  {
    const d = b.cartesia;
    const renewed = lastRenewal(d.renew_day, now).toISOString();
    const base = d.as_of >= renewed ? { left: d.left, since: d.as_of } : { left: d.quota, since: renewed };
    const used = sum(reports, base.since, cartesiaIds).voiceMin * d.per_voice_min;
    const left = Math.max(0, base.left - used);
    const pct = (left / d.quota) * 100;
    services.push({
      id: "cartesia", ...pick(d), left: Math.round(left), pct, level: level(pct), estimated: true, as_of: base.since,
      detail: `נשארו בערך ${Math.round(left / d.per_voice_min)} דקות שיחה עם דוידי. מתחדש ב-${fmt(nextRenewal(d.renew_day, now))}.`,
    });
    if (pct <= 25) alerts.push({ id: "cartesia", level: level(pct), text: `Cartesia: נשארו ${Math.round(pct)}% מהקרדיטים` });
  }

  // OpenAI: prepaid with auto reload
  {
    const d = b.openai;
    const used = sum(reports, d.as_of, cartesiaIds).minutes * d.per_min;
    const left = d.left - used;
    const lv = d.auto_reload ? (left < 2 ? "amber" : "green") : left < 2 ? "red" : left < 5 ? "amber" : "green";
    services.push({
      id: "openai", ...pick(d), left: Math.max(0, +left.toFixed(2)), level: lv, estimated: true, as_of: d.as_of,
      detail: d.auto_reload ? `טעינה אוטומטית פועלת: ${d.reload_note}. כל עוד הכרטיס תקין, זה לא ייגמר.` : "טעינה אוטומטית כבויה.",
    });
    if (lv !== "green") alerts.push({ id: "openai", level: lv, text: `OpenAI: היתרה נמוכה ($${left.toFixed(2)})` });
  }

  // Higgsfield API: prepaid, spending recorded by hf.mjs
  {
    const d = b.higgsfield;
    const spend = ((await settings().get("hf_spend", { type: "json" })) || []);
    const used = spend.filter((x) => x.at >= d.as_of).reduce((a, x) => a + x.usd, 0);
    const monthSpend = spend.filter((x) => x.at >= monthStart).reduce((a, x) => a + x.usd, 0);
    const left = Math.max(0, d.left - used);
    const lv = left < 1.6 ? "red" : left < 5 ? "amber" : "green";
    services.push({
      id: "higgsfield", ...pick(d), left: +left.toFixed(2), level: lv, estimated: true, as_of: d.as_of, month_spend: +monthSpend.toFixed(2),
      detail: `תמונה עולה בערך $0.11, סרטון גוף מלא $1.06–1.59. ${left < 1.6 ? "אין מספיק לסרטון אחד." : ""}`,
    });
    if (lv !== "green") alerts.push({ id: "higgsfield", level: lv, text: `Higgsfield API: נשארו $${left.toFixed(2)}${left < 1.6 ? ", לא מספיק לסרטון" : ""}` });
  }

  // LiveKit: Ship plan, counted in session minutes; beyond the quota it bills per minute, it does not stop
  {
    const d = b.livekit;
    // the free plan's minutes reset on the 1st; the snapshot counts only if it is from this month
    const snap = d.as_of >= monthStart ? d : { used_agent: 0, used_krisp: 0, as_of: monthStart };
    const since = sum(reports, snap.as_of, cartesiaIds).agentMin;
    const agentUsed = snap.used_agent + since, krispUsed = snap.used_krisp + since;
    const left = Math.max(0, d.quota - agentUsed);
    const krispLeft = Math.max(0, d.krisp_quota - krispUsed);
    const pct = Math.min((left / d.quota) * 100, (krispLeft / d.krisp_quota) * 100);
    services.push({
      id: "livekit", ...pick(d), quota: d.krisp_quota, unit: "דקות סינון רעשים", left: krispLeft, pct, level: level(pct), estimated: true, as_of: snap.as_of,
      detail: `החודש: בערך ${agentUsed} מתוך ${d.quota} דקות שיחה, ו-${krispUsed} מתוך ${d.krisp_quota} דקות סינון רעשים (רק בשיחות שסימנו בהן סינון). מעבר למכסה השיחות לא נעצרות: דקת שיחה נוספת עולה $${d.agent_over} ודקת סינון $${d.krisp_over}. מתאפס ב-1 לחודש.`,
    });
    if (pct <= 25) alerts.push({ id: "livekit", level: level(pct), text: `LiveKit: נשארו בערך ${krispLeft} דקות של סינון רעשים החודש` });
  }

  // Netlify: almost all credits go on publishing new versions of the site (15 each); visitors cost very little
  {
    const d = b.netlify;
    const renewed = lastRenewal(d.renew_day, now).toISOString();
    const left = d.as_of >= renewed ? d.left : d.quota;
    const pct = (left / d.quota) * 100;
    services.push({
      id: "netlify", ...pick(d), left, pct, level: level(pct), estimated: true, as_of: d.as_of >= renewed ? d.as_of : renewed,
      detail: `כל עדכון של האתר עולה ${d.per_deploy} קרדיטים (נשארו בערך ${Math.floor(left / d.per_deploy)} עדכונים). כניסות של משתמשים כמעט לא עולות. מתחדש ב-${fmt(nextRenewal(d.renew_day, now))}. טעינה אוטומטית כבויה: אם זה נגמר, האתר עלול להיעצר.`,
    });
    if (pct <= 25) alerts.push({ id: "netlify", level: level(pct), text: `Netlify: נשארו ${Math.round(left)} קרדיטים (בערך ${Math.floor(left / d.per_deploy)} עדכוני אתר)` });
  }

  services.push({
    id: "claude", ...pick(b.claude), level: "green",
    detail: "מנוי קבוע. מריץ את בדיקת הקרדיטים כל בוקר ואת התיקונים והעדכונים במערכת. השימוש כלול במנוי ולא עולה לפי שיחות.",
  });

  // Monthly cost: fixed plans plus what goes beyond them, projected to the end of the month
  const daysTotal = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  const factor = daysTotal / Math.max(1, daysIn);
  const proj = { minutes: month.minutes * factor, faceMin: month.faceMin * factor, agentMin: month.agentMin * factor };
  const fixed = Object.values(b).reduce((a, d) => a + (Number(d.price) || 0), 0);
  const lsIncluded = b.lemonslice.quota / b.lemonslice.per_face_min;
  const lsExtra = Math.max(0, proj.faceMin - lsIncluded) * b.lemonslice.overage_per_min;
  const openai = proj.minutes * b.openai.per_min;
  const lk = Math.max(0, proj.agentMin - b.livekit.quota) * (b.livekit.agent_over || 0.01);
  const hf = services.find((s) => s.id === "higgsfield").month_spend * factor;
  const perMinute = b.lemonslice.price / lsIncluded + b.openai.per_min; // rough variable cost of one conversation minute

  const extraSpent = (await settings().get("spent_extra", { type: "json" })) || [];
  const spent = [...SPENT, ...extraSpent];
  return json({
    now: now.toISOString(),
    spent: { items: spent, total: +spent.reduce((a, x) => a + (Number(x.usd) || 0), 0).toFixed(2) },
    services,
    alerts,
    month: {
      conversations: month.n,
      minutes: Math.round(month.minutes),
      face_minutes: Math.round(month.faceMin),
      projected_minutes: Math.round(proj.minutes),
      fixed,
      extra: { lemonslice: +lsExtra.toFixed(2), openai: +openai.toFixed(2), livekit: lk, higgsfield: +hf.toFixed(2) },
      total: +(fixed + lsExtra + openai + lk + hf).toFixed(2),
      lines: [
        ...Object.entries(b).filter(([, d]) => Number(d.price) > 0).map(([, d]) => ({ label: `${d.name.split(" (")[0]}: מנוי ${d.plan}`, usd: Number(d.price) })),
        { label: "OpenAI (לפי דקות שיחה)", usd: +openai.toFixed(2) },
        { label: "Higgsfield (תמונות וסרטונים)", usd: +hf.toFixed(2) },
        { label: `LemonSlice מעבר ל-${Math.round(lsIncluded)} הדקות שבמנוי`, usd: +lsExtra.toFixed(2) },
        { label: `LiveKit מעבר ל-${b.livekit.quota} דקות השיחה שבמנוי`, usd: +lk.toFixed(2) },
      ],
      per_minute: +perMinute.toFixed(2),
      lemonslice_included_minutes: Math.round(lsIncluded),
    },
  });
};

function pick(d) {
  return { name: d.name, plan: d.plan, price: d.price, quota: d.quota, unit: d.unit, url: d.url, renew_day: d.renew_day, overage: d.overage, auto_reload: d.auto_reload };
}
function fmt(d) {
  return `${d.getUTCDate()}.${d.getUTCMonth() + 1}`;
}
