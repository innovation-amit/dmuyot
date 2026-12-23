// GET /api/schools?q=<school name, city or סמל מוסד>
// School results from the Ministry of Education comparative model (the tender dashboard,
// https://apps.education.gov.il/pobmhvnet/pobmhv). Shared knowledge for every character.
// Agent key or admin only.
import { fail, isAdmin, isAgent, json } from "./_lib.mjs";
import { SCHOOLS } from "./_schools.mjs";

const FIELDS = ["חמישון", "זכאות לבגרות", "מצטיינים", "אנגלית 5 יח\"ל", "מתמטיקה 5 יח\"ל", "טוהר הבחינות", "מניעת נשירה", "שילוב תלמידי חינוך מיוחד", "גיוס לצה\"ל ולשירות"];

export const EXPLAIN =
  "המספרים הם ציון תקן יחסי של משרד החינוך (המודל ההשוואתי של מחוון המכרזים): 500 הוא הממוצע של בתי ספר דומים " +
  "(באותה קבוצת השוואה: שפה, מגזר וחמישון רקע), וכל 100 נקודות הן בערך סטיית תקן. מעל 500 טוב מבתי ספר דומים, מתחת ל-500 חלש מהם, " +
  "מתחת ל-400 נחשב חלש במיוחד. גבוה תמיד טוב יותר, גם במניעת נשירה (גבוה = פחות נשירה) ובטוהר הבחינות. " +
  "חמישון הוא קבוצת הרקע החברתי-כלכלי שלפיה משווים. כשאין מספר, אין נתון לאותה שנה.";

const norm = (t) => String(t || "").replace(/["'״׳\u0591-\u05C7]/g, "").replace(/[\-–.,()]/g, " ").replace(/\s+/g, " ").trim();
const INDEX = SCHOOLS.map((x) => ({ x, key: norm(`${x.n} ${x.c} ${x.s}`) }));

function show(x) {
  const years = Object.keys(x.y).sort();
  return {
    school: x.n, city: x.c, symbol: x.s,
    years: years.map((y) => {
      const row = { year: Number(y) };
      x.y[y].forEach((v, i) => { if (v !== null && v !== undefined) row[FIELDS[i]] = v; });
      return row;
    }),
  };
}

function cityAverage(city, list) {
  const years = [...new Set(list.flatMap((x) => Object.keys(x.y)))].sort();
  return {
    city, count: list.length,
    years: years.map((y) => {
      const row = { year: Number(y) };
      FIELDS.slice(1).forEach((f, i) => {
        const v = list.map((x) => x.y[y]?.[i + 1]).filter((n) => typeof n === "number");
        if (v.length) row[f] = Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10;
      });
      row["בתי ספר עם נתונים"] = list.filter((x) => x.y[y]).length;
      return row;
    }),
  };
}

export default async (req) => {
  if (!isAgent(req) && !isAdmin(req)) return fail("forbidden", 403);
  const q = norm(new URL(req.url).searchParams.get("q")).slice(0, 80);
  if (!q) return fail("q");
  const words = q.split(" ").filter((w) => w.length > 1 || /\d/.test(w));
  const hits = INDEX.filter(({ key }) => words.every((w) => key.includes(w))).map(({ x }) => x);
  if (!hits.length) return json({ found: false, explain: EXPLAIN, note: "לא נמצא בית ספר כזה בנתונים. אפשר לנסות שם אחר, חלק מהשם או את העיר." });
  // a whole city ("התמונה החינוכית של שדרות"): the average of its schools, year by year, and the list
  const cityHits = INDEX.filter(({ x }) => norm(x.c) === q).map(({ x }) => x);
  if (cityHits.length > 1) {
    return json({ found: true, explain: EXPLAIN, city: cityAverage(q, cityHits),
      schools: cityHits.map((x) => `${x.n} (סמל ${x.s})`),
      note: "אלה ממוצעים של כל התיכונים בעיר (לא משוקללים לפי מספר התלמידים). לשאלה על בית ספר מסוים, לשאול לאיזה מהם הכוונה." });
  }
  if (hits.length > 6) {
    return json({ found: true, explain: EXPLAIN, many: hits.length, note: "יש הרבה תוצאות. לשאול לאיזה בית ספר הכוונה.", schools: hits.slice(0, 25).map((x) => `${x.n} (${x.c})`) });
  }
  return json({ found: true, explain: EXPLAIN, schools: hits.map(show) });
};
