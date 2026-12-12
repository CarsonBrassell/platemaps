import { PhoneDiscoverFunnel } from "@/components/mobile/PhoneDiscoverFunnel";

/*
 * Phone Discover. A static shell: everything the funnel shows is read in the
 * browser (the restaurant list from /api/restaurants, the flavor row from
 * /api/discover/flavor-picks), so there is nothing here to render per request.
 * `/m?q=<term>` still arrives from the feed's search and seeds the search box.
 */
export default function PhoneDiscover() {
  return <PhoneDiscoverFunnel />;
}
