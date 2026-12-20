// POST /api/token {character, mode: "free"|"ptt"} : a short-lived LiveKit token that also dispatches the agent
// with the chosen character. Replaces LiveKit's development token server.
import { AccessToken, RoomAgentDispatch, RoomConfiguration } from "livekit-server-sdk";
import { characters, fail, isAdmin, json } from "./_lib.mjs";

const AGENT_NAME = "dmuyot";

export default async (req) => {
  if (req.method !== "POST") return fail("POST only", 405);
  const { character, mode } = await req.json().catch(() => ({}));
  const c = character && (await characters().get(character, { type: "json" }));
  if (!c || (!c.published && !isAdmin(req))) return fail("unknown character", 404);

  const { LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET } = process.env;
  if (!LIVEKIT_URL || !LIVEKIT_API_KEY || !LIVEKIT_API_SECRET) return fail("server not configured", 500);

  const rand = Math.random().toString(36).slice(2, 10);
  const room = `${c.id}-${rand}`;
  const at = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, { identity: `guest-${rand}`, ttl: "40m" });
  at.addGrant({ roomJoin: true, room, canPublish: true, canSubscribe: true, canPublishData: true });
  at.roomConfig = new RoomConfiguration({
    agents: [new RoomAgentDispatch({ agentName: AGENT_NAME, metadata: JSON.stringify({ character: c.id, mode: mode === "ptt" ? "ptt" : "free" }) })],
  });
  return json({ server_url: LIVEKIT_URL, participant_token: await at.toJwt(), room });
};
