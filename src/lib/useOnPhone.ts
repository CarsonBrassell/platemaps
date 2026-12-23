"use client";

import { usePathname } from "next/navigation";

/** True inside the phone app (`/m`). For components both trees draw that look different there. */
export function useOnPhone(): boolean {
  const path = usePathname() ?? "";
  return path === "/m" || path.startsWith("/m/");
}
