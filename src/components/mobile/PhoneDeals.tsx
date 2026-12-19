"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

/**
 * Live discounts. Real entries go in DEALS as { name, offer }. It starts empty on purpose:
 * nothing here is invented. Opened from the pulsing button on the phone Discover screen.
 */
export type Deal = { name: string; offer: string; id?: string; code?: string };
export const DEFAULT_OFFER = "Code PlateMaps at the register";
export const DEFAULT_CODE = "PLATEMAPS";
export const DEALS: Deal[] = [{ id: "1947", name: "Bahia PB Mexican Grill And Juice Bar", offer: "15% off the Cali burrito", code: "PLATEMAPS" }];

export function Search({ value, onChange, placeholder = "Search restaurants, dishes, deals" }: { value?: string; onChange?: (v: string) => void; placeholder?: string }) {
  return (
    <label className="flex min-h-11 items-center gap-2 rounded-full bg-white px-4 text-sm text-zinc-500">
      <span aria-hidden>⌕</span>
      <input
        type="search"
        value={value ?? ""}
        onChange={(e) => onChange?.(e.target.value)}
        readOnly={!onChange}
        placeholder={placeholder}
        aria-label={placeholder}
        className="min-w-0 flex-1 bg-transparent text-zinc-900 outline-none placeholder:text-zinc-500"
      />
    </label>
  );
}

const redeemKey = (d: Deal) => {
  const day = new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
  return `pm-deal-redeemed:${d.id ?? d.name}:${day}`;
};
/** When this deal was redeemed on this device today, as an ISO time, or null. Device-only, no server write. */
function readRedeemed(d: Deal): string | null {
  try { return localStorage.getItem(redeemKey(d)); } catch { return null; }
}

/** Popup for one deal: the screen a customer shows the cashier. The clock runs live so a screenshot cannot pass for it. */
function DealPopup({ deal, onClose, onRedeemed }: { deal: Deal; onClose: () => void; onRedeemed: () => void }) {
  const [now, setNow] = useState<Date | null>(null);
  const [redeemedAt, setRedeemedAt] = useState<string | null>(() => readRedeemed(deal));
  const [copied, setCopied] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const code = deal.code || DEFAULT_CODE;
  useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = prev; window.removeEventListener("keydown", onKey); };
  }, [onClose]);
  function redeem() {
    const at = new Date().toISOString();
    try { localStorage.setItem(redeemKey(deal), at); } catch { /* still shows redeemed for this open */ }
    setRedeemedAt(at);
    onRedeemed();
  }
  async function copy() {
    try { await navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* copy is a convenience */ }
  }
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 px-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={`${deal.name} discount`} onClick={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-2xl bg-white p-5">
        <div className="flex items-center gap-2">
          {redeemedAt ? (
            <svg aria-hidden viewBox="0 0 16 16" className="h-4 w-4 text-[#2fb344]"><path d="M3 8.5l3.2 3.2L13 4.8" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
          ) : (
            <span aria-hidden className="h-2.5 w-2.5 rounded-full bg-[#2fb344]" />
          )}
          <span className="mono-label text-[11px] text-zinc-500">{redeemedAt ? "Redeemed" : "Active now"}</span>
        </div>
        <h4 className="mt-2 font-display text-xl font-semibold text-zinc-900">{deal.name}</h4>
        <p className="mt-1 text-base text-zinc-900">{deal.offer}</p>
        <button type="button" onClick={copy} aria-label={`Copy code ${code}`} className="mt-4 block min-h-11 w-full rounded-2xl border-2 border-dashed border-zinc-400 px-4 py-4 text-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange">
          <span className="block font-mono text-3xl font-bold tracking-widest text-zinc-900">{code}</span>
          <span className="mono-label mt-1 block text-[11px] text-zinc-500">{copied ? "Copied" : "Tap to copy"}</span>
        </button>
        <p className="mt-3 text-center text-sm text-zinc-900">Show this screen to the cashier at the register</p>
        <p className="mono-label mt-1 text-center text-[12px] text-zinc-500" aria-live="off">
          {now ? `${now.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "America/Los_Angeles" })} · ${now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit", timeZone: "America/Los_Angeles" })}` : "\u00a0"}
        </p>
        <div className="mt-4 flex flex-col gap-2">
          {redeemedAt ? (
            <div role="status" className="flex min-h-14 items-center justify-center gap-3 rounded-full bg-[#2fb344]/10 px-4 py-2">
              <span aria-hidden className="flex h-10 w-10 items-center justify-center rounded-full bg-[#2fb344]">
                <svg viewBox="0 0 16 16" className="h-6 w-6 text-white"><path d="M3 8.5l3.2 3.2L13 4.8" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </span>
              <span className="text-base font-semibold text-zinc-900">Redeemed<span className="mono-label ml-2 text-[12px] font-normal text-zinc-500">{new Date(redeemedAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles" })}</span></span>
            </div>
          ) : (
            <button type="button" onClick={redeem} className="min-h-14 rounded-full bg-pm-orange text-base font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange">Redeem</button>
          )}
          <button ref={closeRef} type="button" onClick={onClose} className="min-h-12 rounded-full bg-[#EFE9DA] text-sm font-semibold text-zinc-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange">Close</button>
        </div>
      </div>
    </div>
  );
}

/** The page the button opens: a plain list of active discounts. */
export function CodesPage({ onBack, overlay = false }: { onBack: () => void; overlay?: boolean }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Deal | null>(null);
  const [, bump] = useState(0);
  const shown = DEALS.filter((d) => d.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className={`${overlay ? "fixed" : "absolute"} inset-0 z-[60] overflow-y-auto bg-[#F7F4EC] px-3 pb-6 pt-[calc(4.25rem+env(safe-area-inset-top))]`}>
      <button type="button" onClick={onBack} className="mono-label fixed left-3 top-[max(0.75rem,env(safe-area-inset-top))] z-[70] inline-flex min-h-12 items-center gap-2 rounded-full bg-zinc-900 px-5 text-[13px] font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange">← Back to Discover</button>
      <h3 className="font-display text-2xl font-semibold text-zinc-900">PlateMaps discounts</h3>
      <div className="mt-3"><Search value={q} onChange={setQ} placeholder="Search discounts" /></div>
      {shown.length === 0 ? (
        <p className="mt-10 text-center text-sm text-pm-grey-text">
          {DEALS.length === 0 ? "No active discounts yet. Check back soon." : "No discounts match that search."}
        </p>
      ) : (
        <ul className="mt-3 flex flex-col gap-2">
          {shown.map((d) => (
            <li key={d.name}>
              <button type="button" onClick={() => setOpen(d)} className="flex min-h-11 w-full items-start gap-3 rounded-2xl bg-white px-4 py-3 text-left focus-visible:outline-2 focus-visible:outline-pm-orange">
                <span aria-hidden className="mt-2 h-2.5 w-2.5 shrink-0 rounded-full bg-[#2fb344]" />
                <span className="min-w-0 flex-1">
                  <span className="block font-display text-base font-semibold text-zinc-900">{d.name}</span>
                  <span className="mono-label block text-[11px] text-pm-grey-text">{d.offer || DEFAULT_OFFER}</span>
                </span>
                {readRedeemed(d) ? (
                  <svg aria-label="Redeemed" role="img" viewBox="0 0 16 16" className="mt-1 h-5 w-5 shrink-0 text-[#2fb344]"><path d="M3 8.5l3.2 3.2L13 4.8" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
                ) : (
                  <span aria-hidden className="mt-1 text-pm-orange-text">→</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && <DealPopup deal={open} onClose={() => setOpen(null)} onRedeemed={() => bump((n) => n + 1)} />}
    </div>
  );
}

/** The skinny pulsing entry button. Opens the page of live codes. */
export function DealsButton({ onClick }: { onClick: () => void }) {
  return (
    <>
      <style>{`@keyframes dealpulse{0%,100%{transform:scale(1);box-shadow:0 0 0 0 rgba(212,98,31,.4)}50%{transform:scale(1.02);box-shadow:0 0 0 6px rgba(212,98,31,0)}}@keyframes dealdot{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.45;transform:scale(1.5)}}.dealpulse{animation:dealpulse 2s ease-in-out infinite}.dealdot{animation:dealdot 2s ease-in-out infinite}@media (prefers-reduced-motion:reduce){.dealpulse,.dealdot{animation:none}}`}</style>
      <button type="button" onClick={onClick} className="dealpulse flex h-11 w-full items-center justify-between rounded-full bg-pm-orange px-4 text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pm-orange">
        <span className="flex items-center gap-2 whitespace-nowrap">
          <span aria-hidden className="dealdot h-2 w-2 rounded-full bg-[#39ff14]" />
          <span className="text-sm font-semibold">PlateMaps discounts active now</span>
        </span>
        <span aria-hidden className="text-base leading-none">→</span>
      </button>
    </>
  );
}
