// GET /api/characters : the gallery list (public fields, published characters only)
// With the admin password and ?all=1 it also returns drafts (for testing in the admin).
import { isAdmin, json, listAll, publicView } from "./_lib.mjs";

export default async (req) => {
  const all = await listAll();
  const drafts = new URL(req.url).searchParams.get("all") === "1" && isAdmin(req);
  return json(all.filter((c) => drafts || c.published).map(publicView));
};
