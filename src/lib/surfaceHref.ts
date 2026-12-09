"use client";

import { usePathname } from "next/navigation";

/**
 * One profile screen serves both /m/account (the phone) and /account (the
 * website), so links written as "/m/..." have to land on the surface the
 * visitor is actually on. On the phone they pass through untouched; anywhere
 * else the "/m" prefix is dropped ("/m/friends" -> "/friends").
 */
export function useSurfaceHref() {
  const onPhone = (usePathname() ?? "").startsWith("/m");
  return (href: string) => (onPhone || !href.startsWith("/m/") ? href : href.slice(2));
}
