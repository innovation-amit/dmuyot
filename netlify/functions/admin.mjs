// /api/admin?action=... : everything the admin page does. Every call needs the x-admin-password header.
//   GET  list    all characters, full configs
//   GET  voices  the voices in the ElevenLabs account
//   POST save    multipart form: character fields + optional photo
//   POST delete  {id}
//   POST clone   multipart form: name + sample files -> new ElevenLabs voice
//   POST transcribe multipart file -> {text} (ElevenLabs speech-to-text, Hebrew)
//   POST tts     {voice_id, text, stability, similarity_boost} -> mp3 sample with those voice settings
import { DEFAULT_TIMELINE, DEFAULT_SEARCH_DOMAINS } from "./_timeline.mjs";
import { DEFAULT_GLOBAL_RULES } from "./_rules.mjs";
import { characters, fail, images, isAdmin, json, listAll, settings, slug } from "./_lib.mjs";

const EL = "https://api.elevenlabs.io";
const MAX_PHOTO = 4 * 1024 * 1024;
const MAX_INTRO = 4.5 * 1024 * 1024; // Netlify functions accept about 6MB per request
const FRAMINGS = ["standing", "bust", "sitting", "portrait"];

export default async (req) => {
  if (!isAdmin(req)) return fail("wrong password", 401);
  const action = new URL(req.url).searchParams.get("action");
  try {
    if (action === "list") return json(await listAll());
    if (action === "voices") return voices();
    if (action === "pronunciations") return json((await settings().get("pronunciations", { type: "json" })) || {});
    if (action === "timeline") return json(await getTimeline());
    if (action === "search_domains") return json({ domains: await getSearchDomains() });
    if (action === "global_rules") return json(await getGlobalRules());
    if (req.method !== "POST") return fail("POST only", 405);
    if (action === "save") return save(await req.formData());
    if (action === "delete") return remove(await req.json());
    if (action === "clone") return clone(await req.formData());
    if (action === "tts") return tts(await req.json());
    if (action === "transcribe") return transcribe(await req.formData());
    if (action === "save_pronunciations") return savePronunciations(await req.json());
    if (action === "save_timeline") return saveTimeline(await req.json());
    if (action === "save_search_domains") return saveSearchDomains(await req.json());
    if (action === "save_global_rules") return saveGlobalRules(await req.json());
    if (action === "add_lesson") return addLesson(await req.json());
    if (action === "delete_lesson") return deleteLesson(await req.json());
    if (action === "isolate") return isolate(await req.formData());
    if (action === "cartesia_clone") return cartesiaClone(await req.formData());
    if (action === "cartesia_tts") return cartesiaTts(await req.json());
    return fail("unknown action");
  } catch (e) {
    console.error(e);
    return fail(String(e.message || e), 500);
  }
};

async function voices() {
  const key = process.env.ELEVEN_API_KEY;
  if (!key) return fail("ELEVEN_API_KEY missing", 500);
  const r = await fetch(`${EL}/v1/voices`, { headers: { "xi-api-key": key } });
  if (!r.ok) return fail(`ElevenLabs ${r.status}: ${await r.text()}`, 502);
  const { voices = [] } = await r.json();
  return json(
    voices.map((v) => ({
      voice_id: v.voice_id,
      name: v.name,
      category: v.category,
      gender: v.labels?.gender || "",
      age: v.labels?.age || "",
      preview_url: v.preview_url || "",
      // a cloned voice of a real person stays locked until the person reads a sentence in ElevenLabs
      needs_verification: Boolean(v.voice_verification?.requires_verification && !v.voice_verification?.is_verified),
    })),
  );
}

async function save(form) {
  const field = (k) => String(form.get(k) ?? "").trim();
  const name = field("name");
  if (!name) return fail("חסר שם לדמות");
  const store = characters();

  let id = field("id");
  const existing = id ? await store.get(id, { type: "json" }) : null;
  if (!existing) {
    id = slug(field("slug")) || slug(name) || `c-${Date.now().toString(36)}`;
    if (await store.get(id)) id = `${id}-${Date.now().toString(36).slice(-4)}`;
  }

  const c = {
    ...(existing || { created_at: new Date().toISOString() }),
    id,
    name,
    role: field("role"),
    greeting: field("greeting") || `שלום, אני ${name}. על מה בא לך לדבר?`,
    persona: field("persona"),
    ...knowledgeFields(form, field),
    voice_id: field("voice_id"),
    voice_provider: field("voice_provider") === "cartesia" ? "cartesia" : "elevenlabs",
    keyterms: field("keyterms").split(",").map((s) => s.trim()).filter(Boolean),
    heygen_avatar_id: field("heygen_avatar_id"),
    published: field("published") === "true",
    order: Number(field("order")) || 99,
    voice_settings: {
      stability: clamp01(form.get("voice_stability"), existing?.voice_settings?.stability ?? 0.5),
      similarity_boost: clamp01(form.get("voice_similarity"), existing?.voice_settings?.similarity_boost ?? 0.9),
    },
    setting: field("setting"),
    appearance: field("appearance"),
    lived_until: field("lived_until"),
    web_search: field("web_search") === "true",
    domain: ["torah", "statesman"].includes(field("domain")) ? field("domain") : "general",
    gender: field("gender") === "f" ? "f" : "m",
    framing: FRAMINGS.includes(field("framing")) ? field("framing") : existing?.framing || "bust",
    updated_at: new Date().toISOString(),
  };
  if (!c.voice_id) return fail("צריך לבחור קול");

  const photo = form.get("photo");
  if (photo && typeof photo === "object" && photo.size > 0) {
    if (photo.size > MAX_PHOTO) return fail("התמונה גדולה מ-4MB");
    await images().set(id, await photo.arrayBuffer(), { metadata: { contentType: photo.type || "image/jpeg" } });
    c.imageVersion = (existing?.imageVersion || 0) + 1;
  }

  const intro = form.get("intro");
  if (intro && typeof intro === "object" && intro.size > 0) {
    if (intro.size > MAX_INTRO) return fail("סרטון הכניסה גדול מ-4.5MB. צריך לכווץ אותו או לקצר");
    await images().set(`${id}--intro`, await intro.arrayBuffer(), {
      metadata: { contentType: intro.type || "video/mp4" },
    });
    c.introVersion = (existing?.introVersion || 0) + 1;
  } else if (field("remove_intro") === "true" && c.introVersion) {
    for (const k of ["intro", "pushin", "pullout", "full"]) await images().delete(`${id}--${k}`);
    delete c.introVersion;
  }

  await store.setJSON(id, c);
  return json(c);
}

async function remove({ id } = {}) {
  if (!id) return fail("missing id");
  await characters().delete(id);
  await images().delete(id);
  for (const k of ["intro", "pushin", "pullout", "full", "consent"]) await images().delete(`${id}--${k}`);
  return json({ ok: true });
}

async function clone(form) {
  const key = process.env.ELEVEN_API_KEY;
  if (!key) return fail("ELEVEN_API_KEY missing", 500);
  const name = String(form.get("name") || "").trim();
  const files = form.getAll("files").filter((f) => typeof f === "object" && f.size > 0);
  if (!name || !files.length) return fail("צריך שם ולפחות קובץ קול אחד");

  const body = new FormData();
  body.append("name", name);
  body.append("remove_background_noise", "true");
  for (const f of files) body.append("files", f, f.name);
  const r = await fetch(`${EL}/v1/voices/add`, { method: "POST", headers: { "xi-api-key": key }, body });
  const text = await r.text();
  if (!r.ok) return fail(`ElevenLabs ${r.status}: ${text}`, 502);
  return json(JSON.parse(text));
}

// POST save_pronunciations {words:{plain: with_niqqud}} : used by every character on its next conversation
async function savePronunciations({ words } = {}) {
  const clean = {};
  for (const [k, v] of Object.entries(words || {})) {
    const a = String(k).trim(), b = String(v).trim();
    if (a && b && a.length <= 40 && b.length <= 80) clean[a] = b;
  }
  await settings().setJSON("pronunciations", clean);
  return json({ ok: true, count: Object.keys(clean).length });
}

// GET timeline -> {text, updated_at}: the history every character knows (edited in the admin)
export async function getTimeline() {
  const t = await settings().get("timeline", { type: "json" });
  return t?.text ? t : { text: DEFAULT_TIMELINE, updated_at: null, default: true };
}

// POST save_timeline {text}: one event per line, "year | what happened"
async function saveTimeline({ text } = {}) {
  const lines = String(text || "").split("\n").map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return fail("ציר הזמן ריק. אם רוצים לחזור לגרסה הראשונה, צריך להדביק אותה מחדש");
  const bad = lines.find((l) => !/^[^|]*\d[^|]*\|.+/.test(l));
  if (bad) return fail(`השורה "${bad.slice(0, 60)}" לא בצורה הנכונה. צריך: שנה | מה קרה (לפני הספירה: 586 לפנה״ס | ...)`);
  if (lines.join("\n").length > 40000) return fail("ציר הזמן ארוך מדי (יותר מ-40,000 תווים)");
  await settings().setJSON("timeline", { text: lines.join("\n"), updated_at: new Date().toISOString() });
  return json({ ok: true, count: lines.length });
}

// sites a character may search when "can search the web" is ticked (one list for all characters)
export async function getSearchDomains() {
  const d = await settings().get("search_domains", { type: "json" });
  return Array.isArray(d) && d.length ? d : DEFAULT_SEARCH_DOMAINS;
}

async function saveSearchDomains({ domains } = {}) {
  const clean = [...new Set((domains || []).map((d) => String(d).trim().toLowerCase()
    .replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "")).filter(Boolean))];
  const bad = clean.find((d) => !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d));
  if (bad) return fail(`"${bad}" לא נראה כמו כתובת אתר. צריך לכתוב למשל: amit.org.il`);
  if (!clean.length) return fail("צריך לפחות אתר אחד");
  if (clean.length > 100) return fail("אפשר עד 100 אתרים");
  await settings().setJSON("search_domains", clean);
  return json({ ok: true, count: clean.length });
}

// POST add_lesson {id, text}: feedback the character keeps and follows from its next conversation
async function addLesson({ id, text } = {}) {
  const t = String(text || "").trim();
  if (!t) return fail("צריך לכתוב מה הדמות צריכה לעשות אחרת");
  if (t.length > 600) return fail("הפידבק ארוך מדי. עד 600 תווים, משפט או שניים");
  const store = characters();
  const c = id && (await store.get(id, { type: "json" }));
  if (!c) return fail("לא נמצאה דמות. צריך לבחור דמות ששמורה כבר");
  const lessons = Array.isArray(c.lessons) ? c.lessons : [];
  if (lessons.length >= 60) return fail("יש כבר 60 פידבקים. כדאי למחוק ישנים שכבר לא צריך, או לחבר כמה לאחד");
  lessons.push({ text: t, at: new Date().toISOString() });
  await store.setJSON(id, { ...c, lessons });
  return json({ ok: true, lessons });
}

async function deleteLesson({ id, index } = {}) {
  const store = characters();
  const c = id && (await store.get(id, { type: "json" }));
  if (!c) return fail("לא נמצאה דמות");
  const lessons = (Array.isArray(c.lessons) ? c.lessons : []).filter((_, i) => i !== Number(index));
  await store.setJSON(id, { ...c, lessons });
  return json({ ok: true, lessons });
}

// POST isolate multipart {audio} -> the same speech with background noise removed (ElevenLabs Voice Isolator)
async function isolate(form) {
  const key = process.env.ELEVEN_API_KEY;
  if (!key) return fail("ELEVEN_API_KEY missing", 500);
  const audio = form.get("audio");
  if (!audio || typeof audio !== "object" || !audio.size) return fail("no audio");
  const body = new FormData();
  body.append("audio", audio, audio.name || "voice.wav");
  const r = await fetch(`${EL}/v1/audio-isolation`, { method: "POST", headers: { "xi-api-key": key }, body });
  if (!r.ok) return fail(`ElevenLabs ${r.status}: ${await r.text()}`, 502);
  return new Response(await r.arrayBuffer(), { headers: { "content-type": r.headers.get("content-type") || "audio/mpeg" } });
}

// ---- Cartesia: cloned voices of real people, made only from their own consent recording ----
const CA = "https://api.cartesia.ai";
const CA_VERSION = process.env.CARTESIA_API_VERSION || "2026-08-14";
const caHeaders = () => ({ Authorization: `Bearer ${process.env.CARTESIA_API_KEY}`, "Cartesia-Version": CA_VERSION });

// POST cartesia_clone multipart {id, clip} : the person reads the consent text + a short passage.
// The same recording is kept as the record of consent and is used to make the clone.
async function cartesiaClone(form) {
  if (!process.env.CARTESIA_API_KEY) return fail("CARTESIA_API_KEY missing", 500);
  const id = String(form.get("id") || "");
  const clip = form.get("clip");
  const store = characters();
  const c = id ? await store.get(id, { type: "json" }) : null;
  if (!c) return fail("צריך לשמור את הדמות קודם");
  if (!clip || typeof clip !== "object" || clip.size < 20000) return fail("ההקלטה קצרה מדי");
  if (clip.size > 15 * 1024 * 1024) return fail("ההקלטה ארוכה מדי");

  const buf = await clip.arrayBuffer();
  const type = clip.type || "audio/webm";
  await images().set(`${id}--consent`, buf, { metadata: { contentType: type, recorded_at: new Date().toISOString() } });

  const body = new FormData();
  body.append("clip", new Blob([buf], { type }), clip.name || "consent.webm");
  body.append("name", c.name);
  body.append("language", "he");
  body.append("description", "Cloned with the speaker's recorded consent for an Amit educational avatar");
  const r = await fetch(`${CA}/voices/clone`, { method: "POST", headers: caHeaders(), body });
  const text = await r.text();
  if (!r.ok) return fail(`Cartesia ${r.status}: ${text}`, 502);
  const voice = JSON.parse(text);

  c.voice_provider = "cartesia";
  c.voice_id = voice.id;
  c.consent = { recorded_at: new Date().toISOString(), bytes: buf.byteLength, key: `${id}--consent`, source: form.get("source") === "upload" ? "uploaded file, consent confirmed by admin" : "own recording with spoken consent" };
  c.updated_at = new Date().toISOString();
  await store.setJSON(id, c);
  return json({ ok: true, voice_id: voice.id });
}

// POST cartesia_tts {voice_id, text} -> mp3 sample
async function cartesiaTts({ voice_id, text }) {
  if (!process.env.CARTESIA_API_KEY) return fail("CARTESIA_API_KEY missing", 500);
  if (!voice_id || !text) return fail("voice_id and text required");
  const r = await fetch(`${CA}/tts/bytes`, {
    method: "POST",
    headers: { ...caHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify({
      model_id: process.env.CARTESIA_MODEL || "sonic-3.6",
      transcript: String(text).slice(0, 500),
      voice: { id: voice_id },
      language: "he",
      output_format: { container: "mp3", sample_rate: 44100, bit_rate: 128000 },
    }),
  });
  if (!r.ok) return fail(`Cartesia ${r.status}: ${await r.text()}`, 502);
  return new Response(await r.arrayBuffer(), { headers: { "content-type": "audio/mpeg" } });
}

function clamp01(v, dflt) {
  const n = Number(v);
  return v === null || v === undefined || v === "" || Number.isNaN(n) ? dflt : Math.min(1, Math.max(0, n));
}

async function tts({ voice_id, text, stability, similarity_boost } = {}) {
  const key = process.env.ELEVEN_API_KEY;
  if (!key) return fail("ELEVEN_API_KEY missing", 500);
  if (!voice_id || !text) return fail("צריך קול ומשפט");
  const r = await fetch(`${EL}/v1/text-to-speech/${encodeURIComponent(voice_id)}?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": key, "content-type": "application/json" },
    body: JSON.stringify({
      text: String(text).slice(0, 300),
      model_id: "eleven_v4",
      language_code: "he",
      voice_settings: { stability: clamp01(stability, 0.5), similarity_boost: clamp01(similarity_boost, 0.9) },
    }),
  });
  if (!r.ok) return fail(`ElevenLabs ${r.status}: ${(await r.text()).slice(0, 300)}`, 502);
  return new Response(await r.arrayBuffer(), { headers: { "content-type": "audio/mpeg", "cache-control": "no-store" } });
}

// Materials: free text plus any number of named sources (files, transcripts).
// The agent reads one "knowledge" text, so it is rebuilt here from the parts.
function knowledgeFields(form, field) {
  const free = field("knowledge_free") || (form.has("knowledge_free") ? "" : field("knowledge"));
  let sources = [];
  try {
    sources = JSON.parse(String(form.get("sources") || "[]"))
      .filter((s) => s && s.text)
      .map((s) => ({ name: String(s.name || "מקור").slice(0, 120), text: String(s.text) }));
  } catch {}
  const parts = [free, ...sources.map((s) => `### מקור: ${s.name}\n${s.text.trim()}`)].filter(Boolean);
  return { knowledge_free: free, sources, knowledge: parts.join("\n\n") };
}

async function transcribe(form) {
  const key = process.env.ELEVEN_API_KEY;
  if (!key) return fail("ELEVEN_API_KEY missing", 500);
  const file = form.get("file");
  if (!file || typeof file !== "object" || !file.size) return fail("חסר קובץ");
  if (file.size > 5.5 * 1024 * 1024) return fail("הקובץ גדול מ-5.5MB. צריך לקצר או לכווץ אותו");
  const body = new FormData();
  body.append("model_id", "scribe_v1");
  body.append("language_code", "heb");
  body.append("file", file, file.name || "audio");
  const r = await fetch(`${EL}/v1/speech-to-text`, { method: "POST", headers: { "xi-api-key": key }, body });
  const text = await r.text();
  if (!r.ok) return fail(`ElevenLabs ${r.status}: ${text.slice(0, 300)}`, 502);
  const data = JSON.parse(text);
  return json({ text: data.text || "" });
}

// rules every character follows on top of its own (edited in the admin)
export async function getGlobalRules() {
  const r = await settings().get("global_rules", { type: "json" });
  return typeof r?.text === "string" ? r : { text: DEFAULT_GLOBAL_RULES, updated_at: null, default: true };
}

async function saveGlobalRules({ text } = {}) {
  const t = String(text ?? "").trim();
  if (t.length > 8000) return fail("ההנחיות ארוכות מדי (יותר מ-8,000 תווים)");
  await settings().setJSON("global_rules", { text: t, updated_at: new Date().toISOString() });
  return json({ ok: true });
}
