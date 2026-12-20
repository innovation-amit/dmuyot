// GET /api/image?id=<character id>              : the character's photo.
// GET /api/image?id=<character id>&kind=intro   : the character's walk-in video (supports Range for Safari).
// Public on purpose: LemonSlice fetches the photo to animate the face.
import { images } from "./_lib.mjs";

export default async (req) => {
  const q = new URL(req.url).searchParams;
  const id = q.get("id");
  if (!id) return new Response("missing id", { status: 400 });
  const key = q.get("kind") === "intro" ? `${id}--intro` : id;
  const res = await images().getWithMetadata(key, { type: "arrayBuffer" });
  if (!res) return new Response("not found", { status: 404 });
  const data = new Uint8Array(res.data);
  const headers = {
    "content-type": res.metadata?.contentType || (key === id ? "image/jpeg" : "video/mp4"),
    "cache-control": "public, max-age=300",
    "accept-ranges": "bytes",
  };
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") || "");
  if (range && (range[1] || range[2])) {
    const size = data.length;
    let start = range[1] ? Number(range[1]) : size - Number(range[2]);
    let end = range[1] && range[2] ? Number(range[2]) : size - 1;
    start = Math.max(0, start);
    end = Math.min(end, size - 1);
    if (start > end) return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
    return new Response(data.slice(start, end + 1), {
      status: 206,
      headers: { ...headers, "content-range": `bytes ${start}-${end}/${size}`, "content-length": String(end - start + 1) },
    });
  }
  return new Response(data, { headers: { ...headers, "content-length": String(data.length) } });
};
