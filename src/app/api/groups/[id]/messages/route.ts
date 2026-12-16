import { NextResponse } from "next/server";
import { groupsUser } from "@/lib/groups";
import { chatRead, sendMessage } from "@/lib/groupChat";
import { limitOrReject } from "@/lib/rateLimit";

/** The chat: newest 100 messages (GET), send a message or suggest a spot (POST). Members only, gated like every group route. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await groupsUser();
  if (!user) return NextResponse.json({ enabled: false });
  const { id } = await params;
  const withEvents = new URL(req.url).searchParams.get("events") === "1";
  const res = await chatRead(id, user.id, withEvents);
  if (!res) return NextResponse.json({ enabled: true, error: "Not found." }, { status: 404 });
  return NextResponse.json(
    { enabled: true, ...res, now: new Date().toISOString() },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await groupsUser();
  if (!user) return NextResponse.json({ enabled: false });
  const limited = await limitOrReject({ scope: "groups:chat", key: user.id, max: 60, windowMinutes: 10 });
  if (limited) return limited;
  const { id } = await params;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  const res = await sendMessage(id, user.id, (body ?? {}) as Record<string, unknown>);
  if ("error" in res) return NextResponse.json({ enabled: true, error: res.error }, { status: res.status });
  return NextResponse.json({ enabled: true, ok: true, id: res.id });
}
