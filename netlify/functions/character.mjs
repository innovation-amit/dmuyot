// GET /api/character?id=<id> : the full config, for the LiveKit agent only (x-agent-key header).
import { characters, fail, isAgent, json, settings } from "./_lib.mjs";
import { DEFAULT_TIMELINE } from "./_timeline.mjs";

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
  return json({
    ...c,
    pronunciations,
    timeline,
    image_url: c.imageVersion ? `${site}/api/image?id=${encodeURIComponent(c.id)}&v=${c.imageVersion}` : null,
  });
};
