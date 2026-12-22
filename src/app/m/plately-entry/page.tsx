import { PlatelyDiscoverSample } from "@/components/mobile/PlatelyEntry";

/** SAMPLE: five ways to open "Ask Plately" from phone Discover. `?v=1..5`. Not linked from anywhere. */
export default async function PlatelyEntrySample({ searchParams }: { searchParams: Promise<{ v?: string; real?: string }> }) {
  const { v, real } = await searchParams;
  return <PlatelyDiscoverSample variant={Math.min(5, Math.max(1, Number(v) || 1))} real={!!real} />;
}
