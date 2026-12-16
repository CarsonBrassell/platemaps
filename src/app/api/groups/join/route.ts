import { NextResponse } from "next/server";
import { groupsUser, joinByCode } from "@/lib/groups";
import { limitOrReject } from "@/lib/rateLimit";

/** Joins the signed-in user to the group behind an invite code. Calvin only. */
export async function POST(req: Request) {
  const user = await groupsUser();
  if (!user) return NextResponse.json({ enabled: false });
  const limited = await limitOrReject({ scope: "groups:join", key: user.id, max: 30, windowMinutes: 60 });
  if (limited) return limited;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  const code = (body as { code?: unknown } | null)?.code;
  const res = await joinByCode(user.id, typeof code === "string" ? code : "");
  if ("error" in res) return NextResponse.json({ enabled: true, error: res.error }, { status: 400 });
  return NextResponse.json({ enabled: true, id: res.id });
}
