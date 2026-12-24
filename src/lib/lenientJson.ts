/**
 * The first JSON object in a model reply, forgiving about what models really send: a ```json fence, a sentence before
 * or after it, a trailing comma, or a reply cut off by the token limit (open strings, arrays and braces are closed).
 * Returns null only when there is no object to find. Pure, so it can be run under plain Node.
 */
export function lenientJson(text: string): unknown | null {
  const start = text.indexOf("{");
  if (start < 0) return null;
  const body = text.slice(start);
  const tries: string[] = [];
  const end = body.lastIndexOf("}");
  if (end > 0) tries.push(body.slice(0, end + 1));
  tries.push(body);
  for (const t of tries) {
    const fixed = t.replace(/,\s*([}\]])/g, "$1");
    try { return JSON.parse(fixed); } catch { /* try the repair below */ }
    const r = close(fixed);
    if (r) { try { return JSON.parse(r); } catch { /* next */ } }
  }
  return null;
}

/** Close whatever a truncated reply left open, after dropping a half-written trailing member. */
function close(s: string): string | null {
  let out = "", inStr = false, esc = false; const stack: string[] = [];
  for (const ch of s) {
    out += ch;
    if (inStr) { if (esc) esc = false; else if (ch === "\\") esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true; else if (ch === "{") stack.push("}"); else if (ch === "[") stack.push("]"); else if (ch === "}" || ch === "]") stack.pop();
  }
  if (inStr) out += '"';
  out = out.replace(/,\s*$/, "").replace(/,?\s*"[^"]*"\s*:\s*$/, "").replace(/,?\s*"[^"]*"\s*:\s*"?$/, (m) => (m.endsWith('"') && !/:\s*"$/.test(m) ? m : ""));
  return out.replace(/,\s*$/, "") + stack.reverse().join("");
}
