// GET /api/edudata?topic=&who=&year=&vs=&list=   Agent key or admin only.
// Answers about the ministry's transparency data. Every number is calculated here; the character only explains it.
// Averages of schools are always weighted by the pupils the measure is about. Where the files hold no such count, no average is given.
import { fail, isAdmin, isAgent, json } from "./_lib.mjs";
import D from "./_edudata.mjs";
import { SOURCE, TERMS, UNEXPLAINED } from "./_eduterms.mjs";

const B = D.cols.bagrut, E = D.cols.edu, R = D.cols.draft;
// kind: rate = weighted average, ratio = eligible / pupils, sum = add up, school = one school only
const bag = (label, c, sim, term) => ({ set: "bagrut", kind: "rate", label, term: term || label, i: B.indexOf(c), s: sim ? B.indexOf(sim) : -1, w: 0, pop: "תלמידי י\"ב" });
const TOPICS = {
  bagrut: bag("זכאות לבגרות", "el", "elS"),
  excellence: bag("בגרות מצטיינת", "ex", "exS"),
  english5: bag("5 יחידות אנגלית", "e5", "e5S"), english4: bag("4 יחידות אנגלית", "e4"),
  math5: bag("5 יחידות מתמטיקה", "m5", "m5S"), math4: bag("4 יחידות מתמטיקה", "m4"),
  bagrut_tech: bag("בגרות טק", "tk", "tkS"),
  technology: { set: "tech", kind: "ratio", label: "זכאות טכנולוגית", term: "זכאות טכנולוגית", pop: "תלמידים במגמות טכנולוגיות" },
  persistence: { set: "edu", kind: "school", label: "התמדה", term: "התמדה", i: E.indexOf("ps"), s: E.indexOf("psS") },
  dropout: { set: "edu", kind: "school", label: "נשירה", term: "נשירה", i: E.indexOf("dr"), s: E.indexOf("drS"), lowIsGood: true },
  teachers_ma: { set: "edu", kind: "rate", label: "מורים עם תואר שני", term: "מורים עם תואר שני", i: E.indexOf("ma"), s: -1, w: E.indexOf("te"), pop: "מורים" },
  seniority: { set: "edu", kind: "school", label: "ותק הוראה", term: "ותק הוראה", i: E.indexOf("sen"), s: -1, unit: "שנים" },
  students: { set: "students", kind: "sum", label: "מספר תלמידים", term: "מספר תלמידים", unit: "תלמידים" },
  gifted: { set: "gifted", kind: "sum", label: "מחוננים ומצטיינים", term: "מחוננים ומצטיינים", unit: "תלמידים" },
  draft: { set: "draft", kind: "draft", label: "גיוס", term: "גיוס" },
};

const FIN = { "ך": "כ", "ם": "מ", "ן": "נ", "ף": "פ", "ץ": "צ" };
export const norm = (t) => String(t || "").replace(/["'״׳`’\u0591-\u05C7]/g, "").replace(/[\-–־.,()\/|]/g, " ")
  .replace(/יי/g, "י").replace(/וו/g, "ו").replace(/[ךםןףץ]/g, (c) => FIN[c]).replace(/\s+/g, " ").trim();
const S = Object.entries(D.schools).map(([id, v]) => ({ id, name: v[0], city: v[1], owner: v[2], sup: v[3], sector: v[4], stage: v[5], old: v[6] || null, also: (v[7] || []).filter((a) => a && a !== "None") }));
const BY = new Map(S.map((x) => [x.id, x]));
for (const x of S) {
  x.names = [x.name, ...x.also].map(norm);
  x.key = ` ${[...x.names, norm(x.city), norm(x.owner), x.id].join(" ")} `;
}
const CITIES = new Map(), OWNERS = new Map();
for (const x of S) {
  if (x.city) CITIES.set(norm(x.city), x.city);
  if (x.owner) OWNERS.set(norm(x.owner), x.owner);
  for (const o of Object.values(x.old || {})) { if (o[0]) CITIES.set(norm(o[0]), o[0]); if (o[1]) OWNERS.set(norm(o[1]), o[1]); }
}
const CITY_ALIAS = { "תל אביב": "תל אביב-יפו", "תל אביב יפו": "תל אביב-יפו", "יפו": "תל אביב-יפו", "מודיעין": "מודיעין מכבים רעות", "נצרת עילית": "נוף הגליל", "יהוד": "יהוד נווה אפרים", "בנימין": "מטה בנימין",
  "תא": "תל אביב-יפו", "ראשלצ": "ראשון לציון", "ראשון": "ראשון לציון", "פת": "פתח תקוה", "כפס": "כפר סבא", "בש": "באר שבע", "רג": "רמת גן", "יקנעם": "יקנעם עילית", "חצור": "חצור הגלילית", "מעלות": "מעלות-תרשיחא", "סכנין": "סח'נין" };
for (const [a, c] of Object.entries(CITY_ALIAS)) if (CITIES.has(norm(c))) CITIES.set(norm(a), CITIES.get(norm(c)));
const NET_ALIAS = { "אמית": 'נשי "אמית"', "נשי אמית": 'נשי "אמית"', "אורט": "רשת אורט", "אורט ישראל": "רשת אורט", "עמל": "רשת עמל", "דרכא": "דרכא בתי-ספר", "עתיד": 'עתיד רשת חינוך ובתי ספר בע"מ', "בני עקיבא": "מרכז ישיבות בני עקיבא", "ישיבות בני עקיבא": "מרכז ישיבות בני עקיבא", "ברנקו וייס": "מכון ברנקו וייס", "צביה": "צביה רשת חינוכית תורנית", "חבד": 'רשת חב"ד בארץ הקודש', "החינוך העצמאי": "מרכז החינוך העצמאי", "מעין החינוך התורני": "מעין החינוך התורני" };
const NETS = new Map();
for (const [a, o] of Object.entries(NET_ALIAS)) if (OWNERS.has(norm(o))) NETS.set(norm(a), OWNERS.get(norm(o)));
const NATION = new Set(["", "ארצי", "ארצית", "ישראל", "הארץ", "כל הארץ", "המדינה", "כל בתי הספר", "ממוצע ארצי", "הממוצע הארצי", "בארץ", "בכל הארץ", "בישראל", "מדינת ישראל", "ארץ"].map(norm));
const GROUPS = new Map(Object.entries({ "ממלכתי": ["sup", "ממלכתי"], "ממלכתי דתי": ["sup", "ממלכתי דתי"], "חרדי": ["sup", "חרדי"], "יהודי": ["sector", "יהודי"], "ערבי": ["sector", "ערבי"], "בדואי": ["sector", "בדואי"], "דרוזי": ["sector", "דרוזי"],
  "חרדים": ["sup", "חרדי"], "דתי": ["sup", "ממלכתי דתי"], "ממד": ["sup", "ממלכתי דתי"], "יהודים": ["sector", "יהודי"], "ערבים": ["sector", "ערבי"], "בדואים": ["sector", "בדואי"], "דרוזים": ["sector", "דרוזי"] }).map(([k, v]) => [norm(k), v]));

const at = (x, year) => (x.old && x.old[year]) || [x.city, x.owner];
const place = (x) => `${x.name}, ${x.city || "ללא רשות"}${x.owner && !/^(עירית|מ\.)/.test(x.owner) ? " (" + x.owner.replace(/"/g, "") + ")" : ""}`;
const inTopic = (id, t) => Object.values(D[t.set]).some((y) => y[id]);

// Who is the question about: the whole country, a city, a network, a network in a city, a group, or one school.
export function resolve(who, t) {
  const q = norm(who).replace(/^(?:כל )?(?:בתי ה?ספר|בתי הספר|תיכוני|התיכונימ|תיכונימ)(?: של)? /, "").replace(/^(?:ב|ל|מ)?ה?(?:עיר|עירית|ישוב|מועצה|מועצה מקומית|מועצה אזורית) (?=.)/, "").trim();
  if (NATION.has(q)) return { type: "all", label: "כל הארץ", test: () => true };
  if (/^\d{5,6}$/.test(q)) return BY.has(q) ? { type: "school", x: BY.get(q) } : { type: "none" };
  const g = GROUPS.get(q.replace(/^ב?ה?(?:מגזר|חינוכ|זרמ|פיקוח) /, "").replace(/^ה/, "")) || GROUPS.get(q);
  if (g) return { type: "group", label: `${g[0] === "sup" ? "פיקוח" : "מגזר"} ${g[1]}`, test: (a) => a[g[0]] === g[1] };
  const asCity = (c) => ({ type: "city", label: c, test: (a) => a.city === c });
  if (CITIES.has(q)) return asCity(CITIES.get(q));
  const bare = /^[בלמ]./.test(q) ? q.slice(1) : "";  // "בירושלים", "מאשקלון": the city, never a school that has the word in its name
  if (CITIES.has(bare)) return asCity(CITIES.get(bare));
  const n = q.replace(/^רשת /, "").replace(/^ה?רשת /, "");
  const asNet = (o) => ({ type: "network", label: netLabel(o), test: (a) => a.owner === o });
  if (NETS.has(n)) return asNet(NETS.get(n));
  const net2 = n.replace(/^[בלמ](?:רשת )?/, ""); if (net2 !== n && NETS.has(net2)) return asNet(NETS.get(net2));
  const pool = S.filter((x) => inTopic(x.id, t)), pick = (list) => {
    if (list.length === 1) return { type: "school", x: list[0] };
    return { type: "many", list };
  };
  const exact = pool.filter((x) => x.names.includes(q));
  if (exact.length) return pick(exact);
  // "הדר בחיפה", "תיכון הדר חיפה": a school's full name and its city
  const ws = q.split(" ");
  let said = "";
  for (let i = 1; i < ws.length; i++) {
    const tail = ws.slice(i).join(" "), k = CITIES.has(tail) ? tail : tail[0] === "ב" && CITIES.has(tail.slice(1)) ? tail.slice(1) : "";
    if (!k) continue;
    const c = CITIES.get(k), head = ws.slice(0, i).join(" "), short = head.replace(/^(?:ה?תיכונ|בית ה?ספר) /, "");
    said = said || `${head} ${norm(c)}`;
    for (const h of new Set([head, short])) { const l = pool.filter((x) => x.city === c && x.names.includes(h)); if (l.length) return pick(l); }
  }
  // a city heard or spelled with one letter off ("יוקנעם", "זיכרון יעקב"): only when it can be one city, and the answer says which
  for (const c of [q, bare]) if (c.length >= 5) {
    const l = new Set([...CITIES].filter(([k]) => k.length >= 5 && near(c, k)).map(([, v]) => v));
    if (l.size === 1) return asCity([...l][0]);
  }
  const own = OWNERS.get(q) || OWNERS.get(norm("רשת " + n));  // a smaller body, only when no school carries that name
  if (own) return asNet(own);
  // "אמית שדרות": a network inside a city
  for (const [a, o] of NETS) if (n.startsWith(a + " ")) {
    const rest = n.slice(a.length + 1).replace(/^ב(?=.{3})/, (m) => (CITIES.has(n.slice(a.length + 1)) ? m : ""));
    if (CITIES.has(rest)) {
      const c = CITIES.get(rest), list = pool.filter((x) => x.owner === o && x.city === c);
      if (list.length === 1) return { type: "school", x: list[0] };
      if (list.length) return { type: "both", label: `${netLabel(o)} ב${c}`, test: (y) => y.owner === o && y.city === c };
    }
  }
  const n2 = said.replace(/^ה?רשת /, "");
  const find = (from, s) => { const w = s.split(" ").filter(Boolean); return w.length ? from.filter((x) => w.every((z) => x.key.includes(" " + z + " ") || x.key.includes(" ה" + z + " ") || (z[0] === "ה" && z.length > 3 && x.key.includes(" " + z.slice(1) + " ")))) : []; };
  const loose = (n2 || n).replace(/(^| )(?:בית ספר|בית הספר|התיכונ|תיכונ|מקיפ|ישיבת|אולפנת|אולפנה|ישיבה)(?= |$)/g, " ").replace(/\s+/g, " ").trim();
  for (const s of [q, n, said, loose]) { const l = find(pool, s); if (l.length) return pick(l); }
  for (const s of [q, n, said, loose]) { const l = find(S, s); if (l.length) return { type: "nodata", list: l }; }
  // misheard or spelled differently: one letter off in a word. Never answered directly, only offered as a question.
  const w = loose.split(" ").filter((z) => z.length > 2);
  const l = w.length ? pool.filter((x) => { const k = x.key.trim().split(" "); return w.every((z) => k.some((y) => near(z, y) || near("ה" + z, y))); }) : [];
  return l.length ? { type: "maybe", list: l } : { type: "none" };
}
function near(a, b) {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  const x = a.slice(i), y = b.slice(i);
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1);
}
const netLabel = (o) => (o === 'נשי "אמית"' ? "רשת אמית" : o);

const YEARS = (t) => Object.keys(D[t.set]).map(Number).sort();
function rowsOf(t, year, sc) {
  const out = [];
  if (sc.type === "school") { const v = D[t.set][year]?.[sc.x.id]; return v ? [[sc.x, v]] : out; }
  for (const [id, v] of Object.entries(D[t.set][year] || {})) {
    if (id.startsWith("g|")) { const p = id.split("|"); if (sc.test({ city: p[1], owner: p[2], sup: p[3], sector: p[4] })) out.push([null, v]); continue; }
    const x = BY.get(id); if (!x) continue;
    const [city, owner] = at(x, year);
    if (sc.test({ city, owner, sup: x.sup, sector: x.sector })) out.push([x, v]);
  }
  return out;
}
const r1 = (v) => Math.round(v * 1000 + 1e-7) / 10;
const nation = new Map();  // the country's numbers never change while the server is up
export function measure(t, year, sc) {
  if (sc.type !== "all") return calc(t, year, sc);
  const k = `${t.label}|${year}`;
  if (!nation.has(k)) nation.set(k, calc(t, year, sc));
  return nation.get(k);
}
function calc(t, year, sc) {
  const rows = rowsOf(t, year, sc);
  if (!rows.length) return null;
  if (t.kind === "rate") {
    const ok = rows.filter(([, v]) => v[t.i] !== null && v[t.w] > 0);
    if (!ok.length) return null;
    const w = ok.reduce((a, [, v]) => a + v[t.w], 0);
    const o = { value: r1(ok.reduce((a, [, v]) => a + v[t.i] * v[t.w], 0) / w), of: w, schools: ok.length };
    if (sc.type === "school" && t.s >= 0 && ok[0][1][t.s] !== null) o.similar = r1(ok[0][1][t.s]);
    return o;
  }
  if (t.kind === "ratio") {
    let n = 0, e = 0, x = 0; const tr = new Map();
    for (const [, v] of rows) for (const [name, a, b, c] of v) { n += a; e += b; x += c; const m = tr.get(name) || [0, 0]; m[0] += a; m[1] += b; tr.set(name, m); }
    return n ? { value: r1(e / n), of: n, schools: rows.length, tracks: [...tr].sort((a, b) => b[1][0] - a[1][0]).slice(0, 8).map(([k, m]) => ({ name: k, students: m[0], value: r1(m[1] / m[0]) })) } : null;
  }
  if (t.kind === "sum") {
    if (t.set === "students") {
      const b = rows.reduce((a, [, v]) => a + v[0], 0), g = rows.reduce((a, [, v]) => a + v[1], 0);
      const gans = rows.reduce((a, [x, v]) => a + (x ? 0 : v[0] + v[1]), 0);
      return { value: b + g, boys: b, girls: g, kindergarten: gans, schools: rows.filter(([x]) => x).length };
    }
    const pr = new Map(); for (const [, v] of rows) for (const [k, c] of v) pr.set(k, (pr.get(k) || 0) + c);
    return { value: [...pr.values()].reduce((a, c) => a + c, 0), schools: rows.length, programs: [...pr].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([name, students]) => ({ name, students })) };
  }
  if (sc.type !== "school") return null;
  const v = rows[0][1];
  if (t.kind === "draft") {
    const o = {}, L = { bM: "בנים לצבא", gM: "בנות לצבא", bN: "בנים לשירות לאומי", gN: "בנות לשירות לאומי" };
    for (const [k, l] of Object.entries(L)) { const a = v[R.indexOf(k)], b = v[R.indexOf(k + "S")]; if (a !== null) o[l] = { value: r1(a), similar: b === null ? undefined : r1(b) }; }
    return Object.keys(o).length ? { parts: o } : null;
  }
  if (v[t.i] === null) return null;
  const o = { value: t.unit ? v[t.i] : r1(v[t.i]) };
  if (t.s >= 0 && v[t.s] !== null) o.similar = r1(v[t.s]);
  return o;
}

const YL = (y) => { const n = y + 3760 - 5700, a = "יכלמנסעפצ"[Math.floor(n / 10) - 1], b = n % 10 ? "אבגדהוזחט"[(n % 10) - 1] : ""; return b ? `תש${a}"${b}` : `תש"${a}`; };
const fmt = (n) => Number(n).toLocaleString("en-US");
const unit = (t, v) => (t.unit ? `${fmt(v)} ${t.unit}` : `${v}%`);
function line(t, y, m) {
  if (!m) return `${y}: אין נתון`;
  if (m.parts) return `${y}: ` + Object.entries(m.parts).map(([k, p]) => `${k} ${p.value}%${p.similar !== undefined ? ` (בתי ספר דומים ${p.similar}%)` : ""}`).join(", ");
  let s = `${y}: ${unit(t, m.value)}`;
  if (m.similar !== undefined) s += `, לעומת ${m.similar}% בבתי ספר דומים`;
  if (t.kind === "rate" || t.kind === "ratio") s += ` (מתוך ${fmt(m.of)} ${t.pop}${m.schools > 1 ? `, ${fmt(m.schools)} בתי ספר` : ""})`;
  if (t.set === "students") s += ` (${fmt(m.boys)} בנים, ${fmt(m.girls)} בנות${m.kindergarten ? `, מתוכם ${fmt(m.kindergarten)} בגני ילדים` : ""})`;
  return s;
}
const optionsOf = (list, heard) => ({ found: false, ask: true, options: list.slice(0, 6).map((x) => `${place(x)}, סמל ${x.id}`), total: list.length,
  text: `${heard ? `לא נמצא בדיוק "${heard}", אבל יש שמות דומים.` : `נמצאו ${list.length} בתי ספר מתאימים.`} אל תבחר בעצמך: שאל לאיזה מהם הכוונה והצע עד 3 מהרשימה: ` + list.slice(0, 6).map((x) => `${place(x)} [סמל ${x.id}]`).join("; ") + ". אחרי התשובה פונים שוב לכלי עם הסמל." });

const NATIONAL = { type: "all", label: "כל הארץ", test: () => true };
const p1 = (v) => Math.round(v * 10) / 10;
const points = (d) => `${Math.abs(p1(d))} נקודות אחוז`;
function outOfTen(v) {  // a number a student can picture
  const n = Math.round(v / 10), d = v - n * 10, low = Math.floor(v / 10);
  if (Math.abs(d) > 2.5) return low < 1 || low > 8 ? "" : `בין ${low} ל-${low + 1} מכל 10`;
  if (n < 1 || n > 9) return "";
  return Math.abs(d) <= 0.5 ? `בערך ${n} מכל 10` : d < 0 ? `כמעט ${n} מכל 10` : `קצת יותר מ-${n} מכל 10`;
}
// Facts worth telling, all calculated here. They say what changed or differs, never why.
function highlights(t, d, y) {
  const have = d.years.filter(([, m]) => m && typeof m.value === "number"); if (!have.length || t.kind === "draft") return [];
  const [ly, lm] = have[have.length - 1], out = [], pct = !t.unit;
  if (pct && !t.lowIsGood) { const o = outOfTen(lm.value); if (o) out.push(`במילים פשוטות: ${o} (${lm.value}%, ${ly}).`); }
  if (have.length > 2) {
    const [fy, fm] = have[0], diff = lm.value - fm.value;
    if (pct) out.push(Math.abs(diff) < 1 ? `כמעט בלי שינוי מאז ${fy}.` : `${diff > 0 ? "עלייה" : "ירידה"} של ${points(diff)} מ-${fy} עד ${ly}.`);
    else if (t.kind === "sum" && fm.value) out.push(`${diff >= 0 ? "גידול" : "ירידה"} של ${fmt(Math.abs(diff))} ${t.unit} מ-${fy} עד ${ly}.`);
    const jump = have.slice(1).map(([a, m], i) => [have[i][0], a, m.value - have[i][1].value]).sort((a, b) => Math.abs(b[2]) - Math.abs(a[2]))[0];
    if (pct && jump && Math.abs(jump[2]) >= 3) out.push(`השינוי החד ביותר: ${jump[2] > 0 ? "עלייה" : "ירידה"} של ${points(jump[2])} בין ${jump[0]} ל-${jump[1]}.`);
    const hi = Math.max(...have.map(([, m]) => m.value)); if (lm.value === hi && diff > 0 && !t.lowIsGood) out.push(`${ly} היא השנה הגבוהה ביותר בנתונים.`);
  }
  if (lm.similar !== undefined) { const g = lm.value - lm.similar; out.push(Math.abs(g) < 1 ? `כמעט זהה לבתי ספר דומים (${ly}).` : `${points(g)} ${g > 0 ? "מעל" : "מתחת ל"}${g > 0 ? " " : ""}בתי ספר דומים (${ly}).`); }
  if ((t.kind === "rate" || t.kind === "ratio") && d.sc.type !== "all") {
    const n = measure(t, ly, NATIONAL); if (n) { const g = lm.value - n.value; out.push(Math.abs(g) < 1 ? `כמעט זהה לממוצע הארצי, ${n.value}% (${ly}).` : `${points(g)} ${g > 0 ? "מעל הממוצע הארצי" : "מתחת לממוצע הארצי"}, שהוא ${n.value}% (${ly}).`); }
  }
  return out;
}

// The whole list goes to the board, which scrolls. One message to the page may hold about 15 KB, so a very long list is cut and says so.
function listBoard(l, sc, lead, src) {
  const items = []; let size = 0;
  for (const z of l) {
    const it = { name: sc.type === "city" || sc.type === "both" ? z.x.name : `${z.x.name}, ${z.x.city || ""}`, value: z.m.value, main: true };
    size += Buffer.byteLength(JSON.stringify(it)) + 4; if (size > 12000 || items.length >= 120) break; items.push(it);
  }
  return { items, note: `${lead}${items.length < l.length ? `מוצגים ${items.length} מתוך ${l.length} בתי ספר. ` : `${l.length} בתי ספר. `}${src}.` };
}

export function answer({ topic, who, year, vs, list }) {
  const t = TOPICS[topic];
  if (!t) return { found: false, text: "נושא לא מוכר. הנושאים: " + Object.entries(TOPICS).map(([k, v]) => `${k} (${v.label})`).join(", ") };
  const ys = YEARS(t), last = ys[ys.length - 1], y = year ? Number(year) : null, term = TERMS[t.term];
  const head = `${t.label}: ${term.text}`;
  if (y && !ys.includes(y)) return { found: false, text: `אין נתוני ${t.label} לשנת ${y}. יש נתונים לשנים ${ys[0]} עד ${last}. אמור זאת והצע שנה קיימת, בלי לנחש.` };
  const scopes = [];
  for (const w of vs ? [who, vs] : [who]) {
    const sc = resolve(w, t);
    if (sc.type === "many") return optionsOf(sc.list);
    if (sc.type === "maybe") return optionsOf(sc.list, w);
    if (sc.type === "nodata") return { found: false, text: `${sc.list.length === 1 ? place(sc.list[0]) + " קיים ברשימה" : "יש בתי ספר בשם הזה"}, אבל אין עליו נתוני ${t.label}. אמור שאין נתון, בלי לנחש.` };
    if (sc.type === "none") return { found: false, text: `לא נמצא "${w}" בנתונים. בקש לחזור על השם או לומר באיזו עיר. אל תנחש מספר.` };
    if (sc.type !== "school" && (t.kind === "draft" || (t.kind === "school" && !(list && !vs)))) return { found: false, text: `הנתון "${t.label}" קיים רק לכל בית ספר בנפרד. אי אפשר לחשב ממוצע נכון ל${sc.label}, כי אין בנתונים מספר תלמידים מתאים למדד הזה. אמור זאת והצע לבחור בית ספר מסוים${t.kind === "school" ? `, או לראות את בתי הספר לפי הסדר (פנייה חוזרת לכלי עם ranking)` : ""}.` };
    scopes.push(sc);
  }
  const name = (sc) => (sc.type === "school" ? place(sc.x) + (sc.x.also[0] ? `, מופיע גם בשם ${sc.x.also[0]}` : "") : sc.label);
  const src = `מקור: ${SOURCE}`;
  if (list && scopes.length === 1 && scopes[0].type !== "school") {
    const yy = y || last, sc = scopes[0], min = t.kind === "sum" || t.kind === "school" ? 0 : 20;
    let l = rowsOf(t, yy, sc).filter(([x]) => x).map(([x]) => ({ x, m: measure(t, yy, { type: "school", x }) })).filter((z) => z.m);
    const all = l.length; l = l.filter((z) => !min || z.m.of >= min);
    l.sort((a, b) => (list === "low" ? a.m.value - b.m.value : b.m.value - a.m.value) || (b.m.of || 0) - (a.m.of || 0));
    const top = l.slice(0, 8), tied = l.length ? l.filter((z) => z.m.value === l[0].m.value).length : 0;
    if (!top.length) return { found: false, text: `אין נתוני ${t.label} לבתי ספר ב${sc.label} בשנת ${yy}.` };
    const full = tied > top.length ? listBoard(l.slice(0, tied), sc, `לכולם ${unit(t, top[0].m.value)}. `, src) : listBoard(l, sc, "", src);   // what the board shows
    return { found: true, year: yy, items: top.map((z) => ({ id: z.x.id, name: z.x.name, city: z.x.city, value: z.m.value })),
      text: `${head}\n${sc.label}, ${yy} (${YL(yy)}), ${list === "low" ? "מהנמוך לגבוה" : "מהגבוה לנמוך"}, ${top.length} מתוך ${l.length}:\n` + top.map((z, i) => `${i + 1}. ${place(z.x)}: ${unit(t, z.m.value)}`).join("\n") +
        (tied > top.length ? `\nשים לב: ל-${tied} בתי ספר יש אותו ערך בדיוק (${unit(t, top[0].m.value)}). אמור זאת, ואל תציג את ${top.length} השמות שכאן כאילו הם היחידים.` : "") +
        (full.items.length > top.length ? `\nעל הלוח מוצגים ${full.items.length} בתי ספר, ואפשר לגלול בו. ${top.length} השמות שכאן הם רק תחילת הרשימה, בשבילך: אל תגיד שמוצגים ${top.length}.` : "") +
        (all > l.length ? `\nלא נכללו בתי ספר עם פחות מ-${min} ${t.pop} (${all - l.length}), כי במספר קטן כל תלמיד משנה את האחוז.` : "") + (t.lowIsGood ? "\nבנשירה, מספר נמוך יותר הוא טוב יותר." : "") + `\n${src}, ${yy}.`,
      board: { type: "hbar", unit: t.unit ? "" : "%", title: `${t.label}, ${sc.label}, ${yy}`, ...full } };
  }
  const use = y ? [y] : ys;
  const data = scopes.map((sc) => ({ name: name(sc), sc, years: use.map((yy) => [yy, measure(t, yy, sc)]) }));
  if (data.every((d) => d.years.every(([, m]) => !m))) return { found: false, text: `אין נתוני ${t.label} על ${data.map((d) => d.name).join(" ועל ")}${y ? ` בשנת ${y}` : ""}. אמור שאין נתון, בלי לנחש.` };
  const parts = [head];
  for (const d of data) {
    const have = d.years.filter(([, m]) => m), [ly, lm] = have[have.length - 1] || [];
    parts.push(`\n${d.name}:` + (lm && !y ? `\nהשנה האחרונה עם נתון היא ${ly} (${YL(ly)}).` : ""));
    parts.push(...d.years.map(([yy, m]) => line(t, yy, m)));
    if (lm?.of && lm.of < 20 && t.kind !== "sum") parts.push(`מדובר ב-${lm.of} ${t.pop} בלבד, ולכן כל אחד מהם משנה את האחוז הרבה. ציין זאת.`);
    if (lm?.tracks && d.sc.type === "school") parts.push("לפי מגמה: " + lm.tracks.map((x) => `${x.name} ${x.value}% (${x.students} תלמידים)`).join(", "));
    if (lm?.programs) parts.push("התוכניות הגדולות: " + lm.programs.map((x) => `${x.name} ${fmt(x.students)}`).join(", "));
  }
  if (data.some((d) => d.sc.type !== "school") && t.kind === "rate") parts.push(`\nהממוצע משוקלל לפי מספר ${t.pop}, כך שבית ספר גדול משפיע יותר.`);
  if (t.lowIsGood) parts.push("בנשירה, מספר נמוך יותר הוא טוב יותר.");
  const hl = data.map((d) => [d, highlights(t, d, y)]).filter(([, h]) => h.length);
  if (hl.length) parts.push("\nמה מעניין כאן (כבר מחושב, בוחרים אחד או שניים):", ...hl.map(([d, h]) => (hl.length > 1 ? `${d.name.split(",")[0]}: ` : "") + h.join(" ")));
  if (data.length === 2 && !t.unit && t.kind !== "draft") {
    const yy = [...use].reverse().find((q) => data.every((d) => d.years.find(([a, m]) => a === q && m)));
    if (yy) { const [a, b] = data.map((d) => d.years.find(([q]) => q === yy)[1].value), g = a - b, N = data.map((d) => d.name.split(",")[0]); parts.push(Math.abs(g) < 0.05 ? `ב-${yy} שניהם זהים.` : `ב-${yy} ${g > 0 ? N[0] : N[1]} גבוה ב-${points(g)}.`); }
  }
  parts.push(`${src}. ${y ? `שנת ${y}` : `השנים ${ys[0]} עד ${last}`}.`);
  const short = (d) => d.name.split(",")[0].split(" (")[0], u = t.unit ? "" : "%", note = `${src}.`;
  const rated = t.kind === "rate" || t.kind === "ratio", one = data.length === 1;
  let board = null;
  if (t.kind === "draft") {
    const [yy, m] = [...data[0].years].reverse().find(([, q]) => q) || [], m2 = !one && data[1].years.find(([q]) => q === yy)?.[1];
    if (m && m2) board = { type: "hbar", unit: "%", title: `גיוס והתנדבות, ${yy}`, items: Object.entries(m.parts).flatMap(([k, q]) => [{ name: `${k}: ${short(data[0])}`, value: q.value, main: true }, ...(m2.parts[k] ? [{ name: `${k}: ${short(data[1])}`, value: m2.parts[k].value }] : [])]), note };
    else if (m) board = { type: "hbar", unit: "%", title: `גיוס והתנדבות: ${short(data[0])}, ${yy}`, items: Object.entries(m.parts).flatMap(([k, q]) => [{ name: k, value: q.value, main: true }, ...(q.similar !== undefined ? [{ name: "בתי ספר דומים", value: q.similar }] : [])]), note };
  } else if (use.length > 1) {
    const series = data.map((d) => ({ name: short(d), values: d.years.map(([, m]) => m?.value ?? null) }));
    if (one && data[0].years.some(([, m]) => m?.similar !== undefined)) series.push({ name: "בתי ספר דומים", values: data[0].years.map(([, m]) => m?.similar ?? null) });
    else if (one && rated && data[0].sc.type !== "all") series.push({ name: "כל הארץ", values: use.map((q) => measure(t, q, NATIONAL)?.value ?? null) });
    board = { type: "line", unit: u, title: `${t.label}: ${data.map(short).join(" מול ")}`, labels: use.map(String), series, note };
  } else {
    const items = data.filter((d) => d.years[0][1]).map((d) => ({ name: short(d), value: d.years[0][1].value, main: true }));
    if (one && data[0].years[0][1]?.similar !== undefined) items.push({ name: "בתי ספר דומים", value: data[0].years[0][1].similar });
    if (rated && !data.some((d) => d.sc.type === "all")) { const n = measure(t, y, NATIONAL); if (n) items.push({ name: "כל הארץ", value: n.value }); }
    const pic = one && !t.unit && !t.lowIsGood && items[0].value >= 5;
    board = { type: "hbar", unit: u, title: `${t.label}, ${y}`, items, note, ...(pic ? { people: items[0].value } : {}) };
  }
  return { found: true, text: parts.join("\n"), data: data.map((d) => ({ name: d.name, id: d.sc.x?.id, years: Object.fromEntries(d.years) })), board };
}

export default async (req) => {
  if (!isAgent(req) && !isAdmin(req)) return fail("forbidden", 403);
  const p = new URL(req.url).searchParams, g = (k) => (p.get(k) || "").slice(0, 100).trim();
  if (g("term")) {
    const q = norm(g("term")), k = Object.keys(TERMS).find((x) => norm(x) === q) || Object.keys(TERMS).find((x) => q.includes(norm(x)) || norm(x).includes(q));
    if (UNEXPLAINED.some((x) => norm(x).includes(q) || q.includes(norm(x))) || !k) return json({ found: false, text: "אין לי הסבר רשמי למונח הזה. אמור זאת ואל תנחש." });
    return json({ found: true, text: `${k}: ${TERMS[k].text}` });
  }
  return json(answer({ topic: g("topic"), who: g("who"), year: g("year"), vs: g("vs"), list: g("list") }));
};
