import { PlatelyAsk } from "@/components/mobile/PlatelyAsk";
import { PlatelyChar, type Mood } from "@/components/mobile/PlatelyChar";

/** SAMPLE page for reviewing "Ask Plately" on the real map, with invented restaurants. Not linked from anywhere.
    `?gallery=1` shows every pose of the character on its own. */
export default async function PlatelySample({ searchParams }: { searchParams: Promise<{ gallery?: string; finale?: string; demo?: string }> }) {
  const { gallery, finale, demo } = await searchParams;
  if (gallery) {
    const moods: Mood[] = ["hello", "think", "idea", "circle", "reach", "drive", "ask", "cheer", "found", "snap", "search", "run"];
    return (
      <div className="grid grid-cols-4 gap-2 bg-[#F7F4EC] p-4">
        {moods.map((m) => (
          <div key={m} className="text-center"><PlatelyChar mood={m} className="h-40 w-full" /><div className="mono-label text-[10px]">{m}</div></div>
        ))}
      </div>
    );
  }
  return <PlatelyAsk finale={finale === undefined ? 6 : Math.min(6, Math.max(0, Number(finale) || 0))} demo={!!demo} />;
}
