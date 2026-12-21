// Shared helpers for the character functions.
// Environment variables (set in Netlify, never in the code):
//   ADMIN_PASSWORD      password for the admin page
//   AGENT_KEY           shared secret the LiveKit agent sends to read full configs
//   ELEVEN_API_KEY      ElevenLabs key (voice list and voice cloning)
//   LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET   for issuing room tokens
import { getStore } from "@netlify/blobs";

export const characters = () => getStore({ name: "characters", consistency: "strong" });
export const images = () => getStore({ name: "character-images", consistency: "strong" });
export const settings = () => getStore({ name: "settings", consistency: "strong" });

export const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

export const fail = (message, status = 400) => json({ error: message }, status);

export function isAdmin(req) {
  const want = process.env.ADMIN_PASSWORD;
  return Boolean(want) && req.headers.get("x-admin-password") === want;
}

export function isAgent(req) {
  const want = process.env.AGENT_KEY;
  return Boolean(want) && req.headers.get("x-agent-key") === want;
}

// Public fields only: what the gallery may show to anyone.
export const publicView = (c) => ({
  id: c.id,
  name: c.name,
  role: c.role || "",
  published: Boolean(c.published),
  hasImage: Boolean(c.imageVersion),
  imageVersion: c.imageVersion || 0,
  framing: c.framing || "bust",
  introVersion: c.introVersion || 0,
  sceneVersion: c.sceneVersion || 0,
});

export async function listAll() {
  const store = characters();
  const { blobs } = await store.list();
  const all = await Promise.all(blobs.map((b) => store.get(b.key, { type: "json" })));
  return all.filter(Boolean).sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || a.name.localeCompare(b.name, "he"));
}

export const slug = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
