import { PhoneGroupScreen } from "@/components/mobile/groups/PhoneGroupScreen";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PhoneGroupScreen id={id} />;
}
