// GET /api/characters : the gallery list (public fields, published characters only)
import { json, listAll, publicView } from "./_lib.mjs";

export default async () => {
  const all = await listAll();
  return json(all.filter((c) => c.published).map(publicView));
};
