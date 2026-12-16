import { PhoneGroupJoin } from "@/components/mobile/groups/PhoneGroupJoin";

export default async function Page({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <PhoneGroupJoin code={code} />;
}
