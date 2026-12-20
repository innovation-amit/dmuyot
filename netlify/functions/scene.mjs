// PUT /api/scene?id=<character id>&kind=pushin|pullout   (admin only, body = mp4 bytes)
// Stores the camera-move clips used by the full-body scene mode. Served by /api/image.
import { images, isAdmin, json, fail } from "./_lib.mjs";

const KINDS = ["pushin", "pullout"];

export default async (req) => {
  if (req.method !== "PUT") return fail("method not allowed", 405);
  if (!isAdmin(req)) return fail("unauthorized", 401);
  const q = new URL(req.url).searchParams;
  const id = q.get("id");
  const kind = q.get("kind");
  if (!id || !KINDS.includes(kind)) return fail("bad id or kind");
  const data = await req.arrayBuffer();
  if (!data.byteLength || data.byteLength > 5 * 1024 * 1024) return fail("video must be 1 byte to 5MB");
  await images().set(`${id}--${kind}`, data, { metadata: { contentType: "video/mp4" } });
  return json({ ok: true, key: `${id}--${kind}`, bytes: data.byteLength });
};
