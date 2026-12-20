// Conversation reports from the LiveKit agent, for debugging.
//   POST /api/log   (x-agent-key)      store one report (JSON body)
//   GET  /api/log   (x-admin-password) the latest 40 reports
import { getStore } from "@netlify/blobs";
import { fail, isAdmin, isAgent, json } from "./_lib.mjs";

const logs = () => getStore({ name: "conversation-logs", consistency: "strong" });

export default async (req) => {
  if (req.method === "POST") {
    if (!isAgent(req)) return fail("forbidden", 403);
    let body;
    try {
      body = await req.json();
    } catch {
      return fail("bad json");
    }
    const key = `${new Date().toISOString()}-${Math.random().toString(36).slice(2, 7)}`;
    await logs().setJSON(key, { ...body, received_at: new Date().toISOString() });
    return json({ ok: true, key });
  }
  if (!isAdmin(req)) return fail("forbidden", 403);
  const { blobs } = await logs().list();
  const keys = blobs.map((b) => b.key).sort().reverse().slice(0, 40);
  const items = await Promise.all(keys.map((k) => logs().get(k, { type: "json" })));
  return json(items.filter(Boolean));
};
