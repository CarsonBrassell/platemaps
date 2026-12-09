import { notFound } from "next/navigation";
import { SavedPreview } from "@/components/mobile/saved-preview/SavedPreview";
import { FLAVOR_WHEELS } from "@/lib/flavorWheelSnapshots";

/* Dev-only preview of the Posts / Saved profile tabs; 404s in production. Only
   one snapshot entry (the preview's sample account) is handed to the client. */
export default function Page() {
  if (process.env.NODE_ENV !== "development") notFound();
  const base = FLAVOR_WHEELS["940561ca-05c8-4010-b8a9-f397235378b9"];
  /* The production screenshot reads Cheese · Sweet heat · Charred. */
  const wheel = [...base.wheel];
  const ci = wheel.findIndex(([n]) => n === "Charred");
  if (ci > 2) wheel.splice(2, 0, ...wheel.splice(ci, 1));
  return <SavedPreview wheel={{ ...base, wheel }} />;
}
