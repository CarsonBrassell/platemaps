import type { GroupView } from "@/lib/groupChallenges";

/** Fetch helpers for the Group Challenges screens. Every route answers `{ enabled: false }` to anyone not on the gate. */

export async function getJson<T>(url: string): Promise<(T & { enabled?: boolean; error?: string }) | null> {
  try {
    const r = await fetch(url, { cache: "no-store" });
    return (await r.json()) as T & { enabled?: boolean; error?: string };
  } catch {
    return null;
  }
}

export async function postJson(url: string, body: unknown): Promise<{ ok: boolean; error?: string; id?: string }> {
  try {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = (await r.json()) as { error?: string; id?: string; enabled?: boolean };
    return { ok: r.ok && j.enabled !== false, error: j.error, id: j.id };
  } catch {
    return { ok: false, error: "Check your connection and try again." };
  }
}

export type GroupResponse = { group?: GroupView };

/** "6 days left", "5 hours left", "Ends soon" for a round's end, against the server's clock. */
export function timeLeft(endsAt: string, nowIso: string, clientOffsetMs = 0): string {
  const ms = new Date(endsAt).getTime() - (new Date(nowIso).getTime() + clientOffsetMs);
  if (ms <= 0) return "Round over";
  const h = Math.ceil(ms / 3_600_000);
  if (h > 36) return `${Math.ceil(h / 24)} days left`;
  if (h > 1) return `${h} hours left`;
  return "Ends soon";
}

export function endsLabel(endsAt: string): string {
  const d = new Date(endsAt.length ? new Date(endsAt).getTime() - 60_000 : 0);
  const day = d.toLocaleDateString("en-US", { weekday: "long", timeZone: "America/Los_Angeles" });
  return `ends ${day} 11:59 pm`;
}
