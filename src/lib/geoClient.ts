"use client";

/**
 * One door to "where is the phone", for the browser and the iOS app alike.
 *
 * WHY THIS EXISTS: the app is a WKWebView on platemaps.com. `navigator.geolocation`
 * inside a WKWebView raises a web-level "platemaps.com would like to use your
 * location" prompt that iOS does NOT remember between launches, on top of the
 * system permission — so every cold start asked again. The native
 * `@capacitor/geolocation` plugin goes through CoreLocation directly, where
 * the answer sticks until the person changes it in Settings.
 *
 * So: where the plugin shipped in the binary (build 12+), use it; everywhere
 * else (browser tabs, older builds) fall back to `navigator.geolocation`
 * exactly as before. No caller needs its own "are we native" branch.
 *
 * Also remembers, per device (localStorage, not per tab), that the person has
 * answered the location question, so the on-load ask happens once ever.
 */

const PLUGIN_NAME = "Geolocation";
const ASKED_KEY = "platemaps:asked-location";

export type GeoPosition = { lat: number; lng: number; accuracy: number };
export type GeoErrorKind = "denied" | "failed";
export type GeoPermission = "granted" | "prompt" | "denied";

export type GeoOptions = {
  enableHighAccuracy?: boolean;
  timeout?: number;
  maximumAge?: number;
};

type Native = {
  getCurrentPosition: (o: object) => Promise<{ coords: { latitude: number; longitude: number; accuracy: number } }>;
  watchPosition: (o: object, cb: (p: { coords: { latitude: number; longitude: number; accuracy: number } } | null, err?: unknown) => void) => Promise<string>;
  clearWatch: (o: { id: string }) => Promise<void>;
  checkPermissions: () => Promise<{ location: string }>;
  requestPermissions: () => Promise<{ location: string }>;
};

/**
 * Local testing only: `NEXT_PUBLIC_DEV_LOCATION="lat,lng"` in a git-ignored env file stands in for the device's
 * position on `next dev`, for a browser that cannot be given a location. A production build never reads it.
 */
const DEV_SPOT: GeoPosition | null = (() => {
  if (process.env.NODE_ENV !== "development") return null;
  const [lat, lng] = (process.env.NEXT_PUBLIC_DEV_LOCATION ?? "").split(",").map(Number);
  return lat && lng ? { lat, lng, accuracy: 30 } : null;
})();

/** Sync gate: Capacitor injects its global only inside the app, and only
 *  builds that compiled the plugin answer true. A browser tab answers false
 *  without importing anything. */
export function isNativeGeo(): boolean {
  if (typeof window === "undefined") return false;
  const cap = (window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean; isPluginAvailable?: (n: string) => boolean };
  }).Capacitor;
  return !!cap?.isNativePlatform?.() && !!cap.isPluginAvailable?.(PLUGIN_NAME);
}

/** Boxed: a Capacitor plugin is a Proxy that answers `then`, see pushClient.ts. */
async function loadNative(): Promise<{ n: Native } | null> {
  if (!isNativeGeo()) return null;
  const { Geolocation } = await import("@capacitor/geolocation");
  return { n: Geolocation as unknown as Native };
}

function toPermission(s: string | undefined): GeoPermission {
  if (s === "granted") return "granted";
  if (s === "denied") return "denied";
  return "prompt";
}

/** Reads the current answer without raising any prompt. */
export async function geoPermission(): Promise<GeoPermission> {
  if (DEV_SPOT) return "granted";
  const nat = await loadNative();
  if (nat) {
    try {
      return toPermission((await nat.n.checkPermissions()).location);
    } catch {
      return "prompt";
    }
  }
  try {
    if (typeof navigator !== "undefined" && navigator.permissions?.query) {
      return (await navigator.permissions.query({ name: "geolocation" })).state;
    }
  } catch {
    // Browsers that will not say: treated as "would ask".
  }
  return "prompt";
}

/** True once this device has ever been asked. Survives launches (unlike sessionStorage). */
export function hasAskedForLocation(): boolean {
  try {
    return localStorage.getItem(ASKED_KEY) === "1";
  } catch {
    return false;
  }
}

export function markAskedForLocation(): void {
  try {
    localStorage.setItem(ASKED_KEY, "1");
  } catch {
    // Private mode: the caller's in-memory flag still holds for this page.
  }
}

/**
 * For surfaces that need location to work (the map, Ask Plately): raises the
 * system prompt if the person has never answered or has not allowed it yet.
 * In the app this is the real iOS prompt, shown only while undecided; once
 * answered it never reappears. "denied" means only iOS Settings can change it,
 * so the caller should say so in words.
 */
export async function ensureLocationPermission(): Promise<GeoPermission> {
  markAskedForLocation();
  if (DEV_SPOT) return "granted";
  const nat = await loadNative();
  if (nat) {
    try {
      const now = toPermission((await nat.n.checkPermissions()).location);
      if (now !== "prompt") return now;
      return toPermission((await nat.n.requestPermissions()).location);
    } catch {
      return "prompt";
    }
  }
  const now = await geoPermission();
  if (now !== "prompt" || typeof navigator === "undefined" || !navigator.geolocation) return now;
  // A browser that would still ask: take one cheap fix so the prompt actually
  // appears, and report what the person answered.
  return new Promise<GeoPermission>((resolve) => {
    navigator.geolocation.getCurrentPosition(
      () => resolve("granted"),
      (e) => resolve(e.code === e.PERMISSION_DENIED ? "denied" : "prompt"),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 300_000 },
    );
  });
}

const looksDenied = (e: unknown) => /denied|permission/i.test(String((e as Error)?.message ?? e));

export function currentPosition(
  opts: GeoOptions,
  ok: (p: GeoPosition) => void,
  fail: (kind: GeoErrorKind) => void,
): void {
  markAskedForLocation();
  if (DEV_SPOT) { ok(DEV_SPOT); return; }
  if (isNativeGeo()) {
    void loadNative().then(async (nat) => {
      if (!nat) return fail("failed");
      try {
        const p = await nat.n.getCurrentPosition({
          enableHighAccuracy: opts.enableHighAccuracy ?? false,
          timeout: opts.timeout ?? 10_000,
          maximumAge: opts.maximumAge ?? 0,
        });
        ok({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy });
      } catch (e) {
        fail(looksDenied(e) ? "denied" : "failed");
      }
    });
    return;
  }
  if (typeof navigator === "undefined" || !navigator.geolocation) return fail("failed");
  navigator.geolocation.getCurrentPosition(
    (p) => ok({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
    (e) => fail(e.code === e.PERMISSION_DENIED ? "denied" : "failed"),
    opts,
  );
}

/** Returns a stop function. */
export function watchPosition(
  opts: GeoOptions,
  ok: (p: GeoPosition) => void,
  fail: (kind: GeoErrorKind) => void,
): () => void {
  markAskedForLocation();
  if (DEV_SPOT) { ok(DEV_SPOT); return () => {}; }
  if (isNativeGeo()) {
    let id: string | null = null;
    let stopped = false;
    void loadNative().then(async (nat) => {
      if (!nat) return fail("failed");
      try {
        const watchId = await nat.n.watchPosition(
          {
            enableHighAccuracy: opts.enableHighAccuracy ?? true,
            timeout: opts.timeout ?? 15_000,
            maximumAge: opts.maximumAge ?? 5_000,
          },
          (p, err) => {
            if (p) ok({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy });
            else if (err) fail(looksDenied(err) ? "denied" : "failed");
          },
        );
        id = watchId;
        if (stopped) void nat.n.clearWatch({ id: watchId });
      } catch {
        fail("failed");
      }
    });
    return () => {
      stopped = true;
      if (id) void loadNative().then((nat) => nat?.n.clearWatch({ id: id as string }));
    };
  }
  if (typeof navigator === "undefined" || !navigator.geolocation) {
    fail("failed");
    return () => {};
  }
  const id = navigator.geolocation.watchPosition(
    (p) => ok({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
    (e) => fail(e.code === e.PERMISSION_DENIED ? "denied" : "failed"),
    opts,
  );
  return () => navigator.geolocation.clearWatch(id);
}
