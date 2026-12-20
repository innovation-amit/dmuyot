// GET /api/character?id=<id> : the full config, for the LiveKit agent only (x-agent-key header).
import { characters, fail, isAgent, json } from "./_lib.mjs";

export default async (req) => {
  if (!isAgent(req)) return fail("forbidden", 403);
  const id = new URL(req.url).searchParams.get("id");
  const c = id && (await characters().get(id, { type: "json" }));
  if (!c) return fail("not found", 404);
  const site = new URL(req.url).origin;
  return json({
    ...c,
    image_url: c.imageVersion ? `${site}/api/image?id=${encodeURIComponent(c.id)}&v=${c.imageVersion}` : null,
  });
};
