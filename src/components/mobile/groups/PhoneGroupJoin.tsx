"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth, useLeaderboardNudgeAccess } from "@/lib/auth";
import { postJson } from "./groupsClient";

/** /m/groups/join/<code>: adds the signed-in user to the group, then opens it. */
export function PhoneGroupJoin({ code }: { code: string }) {
  const { loading, isSignedIn } = useAuth();
  const access = useLeaderboardNudgeAccess();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (loading || !isSignedIn || !access) return;
    postJson("/api/groups/join", { code }).then((r) => {
      if (r.ok && r.id) router.replace(`/m/groups/${r.id}`);
      else setError(r.error ?? "That invite link doesn't work.");
    });
  }, [loading, isSignedIn, access, code, router]);

  return (
    <div className="px-4 pt-10 text-center">
      <p className="font-display text-lg font-semibold text-zinc-900">
        {error ?? (!loading && !isSignedIn ? "Sign in to join this group" : !loading && !access ? "Groups aren't available yet." : "Joining the group...")}
      </p>
      {!loading && !isSignedIn && (
        <Link href="/m/account" className="mt-4 inline-flex min-h-11 items-center rounded-full bg-pm-orange px-6 text-sm font-semibold text-[#F7F4EC]">
          Sign in
        </Link>
      )}
      <p className="mt-4 text-sm text-pm-grey-text">
        <Link href="/m/friends" className="underline underline-offset-2">Back to Friends</Link>
      </p>
    </div>
  );
}
