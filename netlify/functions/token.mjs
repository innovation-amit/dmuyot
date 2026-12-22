// POST /api/token {character, mode: "free"|"ptt"} or {panel: [id, id], topic} : a short-lived LiveKit token that also dispatches the agent
// with the chosen character. Replaces LiveKit's development token server.
import { AccessToken, RoomAgentDispatch, RoomConfiguration } from "livekit-server-sdk";
import { characters, fail, isAdmin, json } from "./_lib.mjs";

const AGENT_NAME = "dmuyot";

export default async (req) => {
  if (req.method !== "POST") return fail("POST only", 405);
  const { character, mode, panel, topic, depth, noise } = await req.json().catch(() => ({}));
  const ids = Array.isArray(panel) && panel.length === 2 && panel[0] !== panel[1] ? panel.map(String) : null;
  const all = await Promise.all((ids || [character]).map((id) => id && characters().get(id, { type: "json" })));
  if (all.some((x) => !x || (!x.published && !isAdmin(req)))) return fail("unknown character", 404);
  const c = all[0];

  const { LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET } = process.env;
  if (!LIVEKIT_URL || !LIVEKIT_API_KEY || !LIVEKIT_API_SECRET) return fail("server not configured", 500);

  const rand = Math.random().toString(36).slice(2, 10);
  const room = `${ids ? "panel-" : ""}${c.id}-${rand}`;
  const at = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, { identity: `guest-${rand}`, ttl: "40m" });
  at.addGrant({ roomJoin: true, room, canPublish: true, canSubscribe: true, canPublishData: true });
  at.roomConfig = new RoomConfiguration({
    agents: [new RoomAgentDispatch({ agentName: AGENT_NAME, metadata: JSON.stringify(
      ids
        ? { panel: ids, topic: String(topic || "").slice(0, 300), mode: "free", depth: depth === "light" ? "light" : "deep", noise: noise === true }
        : { character: c.id, mode: mode === "ptt" ? "ptt" : "free", noise: noise === true },
    ) })],
  });
  return json({ server_url: LIVEKIT_URL, participant_token: await at.toJwt(), room });
};
