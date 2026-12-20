// /api/scene (admin only): stores the generated media of a character.
//   PUT  ?id=<id>&kind=<kind>            body = file bytes
//   POST ?id=<id>&kind=<kind>&url=<https> the server downloads the file (Higgsfield results)
// kinds: photo (the live face, 2:3 chest-up), full (full-body still), intro (idle loop),
//        pushin / pullout (camera moves between full body and the live face)
import { characters, fail, images, isAdmin, json } from "./_lib.mjs";

const KINDS = ["photo", "full", "intro", "pushin", "pullout"];
const MAX = 6 * 1024 * 1024;

export default async (req) => {
  if (!isAdmin(req)) return fail("unauthorized", 401);
  const q = new URL(req.url).searchParams;
  const id = q.get("id"), kind = q.get("kind");
  if (!id || !KINDS.includes(kind)) return fail("bad id or kind");
  const store = characters();
  const c = await store.get(id, { type: "json" });
  if (!c) return fail("character not found", 404);

  let data, type;
  if (req.method === "PUT") {
    data = await req.arrayBuffer();
    type = req.headers.get("content-type") || "";
  } else if (req.method === "POST") {
    const url = q.get("url") || "";
    if (!/^https:\/\//.test(url)) return fail("bad url");
    const r = await fetch(url);
    if (!r.ok) return fail(`download ${r.status}`, 502);
    data = await r.arrayBuffer();
    type = r.headers.get("content-type") || "";
  } else return fail("method not allowed", 405);
  if (!data.byteLength || data.byteLength > MAX) return fail("file must be 1 byte to 6MB");

  const isImg = kind === "photo" || kind === "full";
  if (!type || type === "application/octet-stream") type = isImg ? "image/jpeg" : "video/mp4";
  await images().set(kind === "photo" ? id : `${id}--${kind}`, data, { metadata: { contentType: type } });

  if (kind === "photo") { c.imageVersion = (c.imageVersion || 0) + 1; c.sceneFor = c.imageVersion; }
  if (kind === "full") c.fullVersion = (c.fullVersion || 0) + 1;
  if (kind === "intro") c.introVersion = (c.introVersion || 0) + 1;
  if (kind === "pushin" || kind === "pullout") c.sceneVersion = (c.sceneVersion || 0) + 1;
  c.updated_at = new Date().toISOString();
  await store.setJSON(id, c);
  return json({ ok: true, bytes: data.byteLength, imageVersion: c.imageVersion || 0, introVersion: c.introVersion || 0 });
};
