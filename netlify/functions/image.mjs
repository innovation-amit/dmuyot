// GET /api/image?id=<character id> : the character's photo.
// Public on purpose: LemonSlice fetches it to animate the face.
import { images } from "./_lib.mjs";

export default async (req) => {
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return new Response("missing id", { status: 400 });
  const res = await images().getWithMetadata(id, { type: "arrayBuffer" });
  if (!res) return new Response("not found", { status: 404 });
  return new Response(res.data, {
    headers: {
      "content-type": res.metadata?.contentType || "image/jpeg",
      "cache-control": "public, max-age=300",
    },
  });
};
