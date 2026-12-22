// GET /api/character?id=<id> : the full config, for the LiveKit agent only (x-agent-key header).
import { characters, fail, isAgent, json, settings } from "./_lib.mjs";
import { DEFAULT_TIMELINE, DEFAULT_SEARCH_DOMAINS } from "./_timeline.mjs";
import { DEFAULT_GLOBAL_RULES } from "./_rules.mjs";

export default async (req) => {
  if (!isAgent(req)) return fail("forbidden", 403);
  const id = new URL(req.url).searchParams.get("id");
  const c = id && (await characters().get(id, { type: "json" }));
  if (!c) return fail("not found", 404);
  const site = new URL(req.url).origin;
  // words every character must pronounce a certain way (edited in the admin)
  const pronunciations = (await settings().get("pronunciations", { type: "json" })) || {};
  // the shared history timeline (edited in the admin); each character splits it by lived_until
  const timeline = (await settings().get("timeline", { type: "json" }))?.text || DEFAULT_TIMELINE;
  const sd = await settings().get("search_domains", { type: "json" });
  const base_domains = Array.isArray(sd) && sd.length ? sd : DEFAULT_SEARCH_DOMAINS;
  // a statesman also searches sources on world affairs and diplomacy
  const STATESMAN = ["britannica.com", "un.org", "cfr.org", "foreignaffairs.com", "brookings.edu", "inss.org.il", "knesset.gov.il", "idi.org.il", "bbc.com", "reuters.com", "apnews.com", "timesofisrael.com", "jpost.com", "haaretz.co.il"];
  const search_domains = c.domain === "statesman" ? [...new Set([...base_domains, ...STATESMAN])].slice(0, 100) : base_domains;
  // rules for all characters, on top of each character's own (edited in the admin)
  const gr = await settings().get("global_rules", { type: "json" });
  const global_rules = typeof gr?.text === "string" ? gr.text : DEFAULT_GLOBAL_RULES;
  return json({
    ...c,
    global_rules,
    search_domains,
    pronunciations,
    timeline,
    image_url: c.imageVersion ? `${site}/api/image?id=${encodeURIComponent(c.id)}&v=${c.imageVersion}` : null,
  });
};
