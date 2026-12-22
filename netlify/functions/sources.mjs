// GET /api/sources?ref=<verse>      -> the verse in Hebrew + what the main commentators say on it
// GET /api/sources?q=<words>        -> where in the Jewish library these words or ideas appear
// For characters whose knowledge is the Jewish library (Tanakh, Targum, Rashi and the other
// commentators, Midrash, Talmud). Source: Sefaria's open library. Agent key or admin only.
import { fail, isAdmin, isAgent, json } from "./_lib.mjs";

const SEFARIA = "https://www.sefaria.org";
// the commentators a student is most likely to hear about, in this order
const PREFERRED = ["תרגום אונקלוס", "רש\"י", "רמב\"ן", "אבן עזרא", "רשב\"ם", "ספורנו", "אור החיים", "רד\"ק", "כלי יקר", "מלבי\"ם", "חזקוני", "בעל הטורים"];
const MAX_COMMENTATORS = 6;

const clean = (t) =>
  (Array.isArray(t) ? t.flat(Infinity).join(" ") : String(t || ""))
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

async function getJson(path, opts) {
  const r = await fetch(SEFARIA + path, { ...opts, headers: { accept: "application/json", ...(opts?.headers || {}) } });
  if (!r.ok) throw new Error(`Sefaria ${r.status}`);
  return r.json();
}

async function hebrewText(ref, limit) {
  const d = await getJson(`/api/v3/texts/${encodeURIComponent(ref)}?version=hebrew`);
  const v = (d.versions || [])[0];
  return { text: clean(v?.text).slice(0, limit), heRef: d.heRef || ref };
}

async function byRef(raw) {
  const name = await getJson(`/api/name/${encodeURIComponent(raw)}`);
  if (!name.is_ref || !name.ref) return { found: false, note: `לא זיהיתי את המקום "${raw}". כדאי לנסות שם ספר, פרק ופסוק, למשל: בראשית מד יח` };
  const ref = name.ref;
  const [verse, related] = await Promise.all([hebrewText(ref, 1200), getJson(`/api/related/${encodeURIComponent(ref)}`)]);
  // one entry per commentator, the verse-level ref ("Rashi on Genesis 44:18", not ":1")
  const seen = new Map();
  for (const l of related.links || []) {
    if (!["Commentary", "Targum"].includes(l.category)) continue;
    const he = (l.collectiveTitle?.he || l.heTitle || "").trim();
    if (!he || seen.has(he)) continue;
    const verseRef = l.category === "Targum" ? l.sourceRef : String(l.sourceRef || "").replace(/:\d+$/, "");
    seen.set(he, { name: he, ref: verseRef });
  }
  const all = [...seen.values()];
  const rank = (c) => {
    const i = PREFERRED.findIndex((p) => c.name.startsWith(p));
    return i < 0 ? 99 : i;
  };
  const chosen = all.sort((a, b) => rank(a) - rank(b)).slice(0, MAX_COMMENTATORS);
  const commentaries = (
    await Promise.all(
      chosen.map(async (c) => {
        try {
          const t = await hebrewText(c.ref, 900);
          return t.text ? { name: c.name, text: t.text } : null;
        } catch {
          return null;
        }
      }),
    )
  ).filter(Boolean);
  return {
    found: true,
    ref: verse.heRef,
    text: verse.text,
    commentaries,
    more: all.length > chosen.length ? all.slice(0, 40).map((c) => c.name).filter((n) => !chosen.some((x) => x.name === n)) : [],
  };
}

async function bySearch(q) {
  const body = {
    query: q, type: "text", size: 8, field: "naive_lemmatizer", source_proj: true, slop: 10,
    sort_fields: ["pagesheetrank"], sort_method: "score", sort_reverse: false, sort_score_missing: 0.04,
    filters: [], filter_fields: [], aggs: [],
  };
  const d = await getJson("/api/search-wrapper", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const out = [];
  for (const h of d.hits?.hits || []) {
    const s = h._source || {};
    const r = s.heRef || s.ref;
    if (!r || out.some((o) => o.ref === r)) continue;
    out.push({ ref: r, text: clean(s.exact || s.naive_lemmatizer).slice(0, 300) });
    if (out.length >= 5) break;
  }
  return { found: out.length > 0, results: out };
}

export default async (req) => {
  if (!isAgent(req) && !isAdmin(req)) return fail("forbidden", 403);
  const p = new URL(req.url).searchParams;
  const ref = (p.get("ref") || "").trim().slice(0, 120);
  const q = (p.get("q") || "").trim().slice(0, 200);
  if (!ref && !q) return fail("ref or q");
  try {
    return json(ref ? await byRef(ref) : await bySearch(q));
  } catch (e) {
    return json({ found: false, note: "הספרייה לא זמינה כרגע", error: String(e.message || e).slice(0, 200) });
  }
};
