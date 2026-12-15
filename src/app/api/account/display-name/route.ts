import { NextResponse } from "next/server";
import { accountJson } from "@/lib/account";
import { getUserById, updateUserDisplayName } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { limitOrReject } from "@/lib/rateLimit";
import { checkDisplayName } from "@/lib/username";

/**
 * Change the display Name (the free-form one on the profile header; the unique
 * @username is /api/account/username). No password check for the same reason
 * the username route has none: the worst a borrowed phone can do is rename
 * you, and you can rename yourself back.
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const limited = await limitOrReject({
    scope: "account-display-name:user",
    key: user.id,
    max: 20,
    windowMinutes: 60,
  });
  if (limited) return limited;

  let displayName: unknown;
  try {
    ({ displayName } = await req.json());
  } catch {
    displayName = undefined;
  }

  const checked = checkDisplayName(displayName);
  if (!checked.ok) {
    return NextResponse.json({ error: checked.error }, { status: checked.status });
  }

  await updateUserDisplayName(user.id, checked.value);

  const fresh = await getUserById(user.id);
  if (!fresh) return NextResponse.json({ error: "Account not found." }, { status: 404 });

  return NextResponse.json(accountJson(fresh));
}
