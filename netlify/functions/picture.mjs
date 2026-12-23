// GET /api/picture?q=<what to show>
// A free picture for the characters' board, from Wikimedia Commons (free licences, with credit).
// Agent key or admin only.
import { fail, isAdmin, isAgent, json } from "./_lib.mjs";

const API = "https://commons.wikimedia.org/w/api.php";
const strip = (t) => String(t || "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();

export default async (req) => {
  if (!isAgent(req) && !isAdmin(req)) return fail("forbidden", 403);
  const q = (new URL(req.url).searchParams.get("q") || "").trim().slice(0, 120);
  if (!q) return fail("q");
  const u = new URL(API);
  Object.entries({
    action: "query", format: "json", origin: "*", generator: "search", gsrnamespace: "6", gsrlimit: "8",
    gsrsearch: `${q} filetype:bitmap`, prop: "imageinfo", iiprop: "url|mime|extmetadata", iiurlwidth: "900",
  }).forEach(([k, v]) => u.searchParams.set(k, v));
  try {
    const r = await fetch(u, { headers: { "user-agent": "dmuyot-board/1.0 (innovation@amit.org.il)" } });
    const d = await r.json();
    const pages = Object.values(d?.query?.pages || {}).sort((a, b) => (a.index || 0) - (b.index || 0));
    for (const p of pages) {
      const ii = p.imageinfo?.[0];
      if (!ii || !/image\/(jpeg|png)/.test(ii.mime || "")) continue;
      const m = ii.extmetadata || {};
      return json({
        found: true,
        url: ii.thumburl || ii.url,
        title: strip(m.ObjectName?.value) || p.title.replace(/^File:/, "").replace(/\.\w+$/, ""),
        credit: [strip(m.Artist?.value), strip(m.LicenseShortName?.value)].filter(Boolean).join(", ").slice(0, 140) + ", Wikimedia Commons",
        description: strip(m.ImageDescription?.value).slice(0, 300),
      });
    }
    return json({ found: false });
  } catch (e) {
    return json({ found: false, error: String(e.message || e).slice(0, 200) });
  }
};
