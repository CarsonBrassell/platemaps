import { notFound } from "next/navigation";
import { FlavorFlashPreview } from "@/components/dev/FlavorFlashPreview";

/* Dev-only preview of the flavor flash; 404s in production. */
export default function Page() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <FlavorFlashPreview />;
}
