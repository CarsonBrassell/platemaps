import { notFound } from "next/navigation";
import { PlatelyAsk } from "@/components/mobile/PlatelyAsk";
import { PlatelyChar, type FoodKind, type Mood } from "@/components/mobile/PlatelyChar";

/** SAMPLE page for reviewing "Ask Plately" on the real map, with invented restaurants. Not linked from anywhere.
    `?gallery=1` shows every pose of the character on its own. */
export default async function PlatelySample({ searchParams }: { searchParams: Promise<{ gallery?: string; finale?: string; demo?: string; q?: string; real?: string }> }) {
  if (process.env.VERCEL_ENV === "production") notFound(); // samples are for previews only
  const { gallery, finale, demo, q, real } = await searchParams;
  if (gallery) {
    const moods: Mood[] = ["hello", "think", "idea", "circle", "reach", "drive", "ask", "cheer", "found", "snap", "search", "run", "phone", "paper", "look", "menu", "coin", "measure", "sweep", "shrug", "nod", "hot"];
    const foods: FoodKind[] = ["taco", "pizza", "burrito", "burger", "bowl", "pasta", "sushi", "ribs", "wings", "pancakes", "icecream", "coffee", "fries", "salad", "donut"];
    return (
      <div className="grid grid-cols-4 gap-2 bg-[#F7F4EC] p-4">
        {moods.map((m) => (
          <div key={m} className="text-center"><PlatelyChar mood={m} className="h-40 w-full" /><div className="mono-label text-[10px]">{m}</div></div>
        ))}
        <div className="text-center"><PlatelyChar mood="idea" food="taco" className="h-40 w-full" /><div className="mono-label text-[10px]">idea + taco</div></div>
        {foods.map((f) => (
          <div key={f} className="text-center"><PlatelyChar mood="food" food={f} className="h-40 w-full" /><div className="mono-label text-[10px]">food: {f}</div></div>
        ))}
      </div>
    );
  }
  return <PlatelyAsk finale={Math.min(6, Math.max(0, Number(finale) || 6))} demo={!!demo} autoQ={q?.slice(0, 120)} real={!!real} />;
}
