import { notFound } from "next/navigation";
import { PhoneShootsScreen } from "@/components/mobile/PhoneShootsScreen";
import { getShootBoard, isTeamMember } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";

/**
 * Content shoots, team only. The daily push opens this screen.
 *
 * Anyone not on the team (`users.is_team`, set with `npm run shoots -- team`)
 * gets the ordinary 404, so the screen is not announced to people it is not
 * for. Rendered with the board already loaded so the tap from a notification
 * lands on the answer form, not a spinner.
 */
export default async function Page() {
  const user = await getCurrentUser();
  if (!user || !(await isTeamMember(user.id))) notFound();
  const board = await getShootBoard(user.id);
  return <PhoneShootsScreen initial={board} meId={user.id} />;
}
