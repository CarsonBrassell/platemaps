import { NextResponse } from "next/server";
import { getGroupView, groupAction, groupsUser } from "@/lib/groups";
import { limitOrReject } from "@/lib/rateLimit";

/** One group with its standings (GET), and the actions on it (POST). Calvin only. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await groupsUser();
  if (!user) return NextResponse.json({ enabled: false });
  const { id } = await params;
  const group = await getGroupView(id, user.id, { feed: new URL(req.url).searchParams.get("tab") === "feed" });
  if (!group) return NextResponse.json({ enabled: true, error: "Not found." }, { status: 404 });
  return NextResponse.json({ enabled: true, group }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await groupsUser();
  if (!user) return NextResponse.json({ enabled: false });
  const limited = await limitOrReject({ scope: "groups:act", key: user.id, max: 60, windowMinutes: 60 });
  if (limited) return limited;
  const { id } = await params;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  const res = await groupAction(user.id, id, (body ?? {}) as Record<string, unknown>);
  if ("error" in res) return NextResponse.json({ enabled: true, error: res.error }, { status: res.status });
  return NextResponse.json({ enabled: true, ok: true });
}
