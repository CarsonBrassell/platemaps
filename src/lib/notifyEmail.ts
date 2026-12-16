/**
 * HTML + text bodies for the three emails the notification cron sends:
 * the welcome, the weekly "what's new this week" digest and the inactivity nudge.
 *
 * Pure (no database, no env), so `probe/notify-plan/build-previews.mts` renders
 * the same markup the cron sends. Same rules as scripts/lib/whatsnew-email.mjs:
 * table layout, inline styles, no web fonts, no JS. Every one carries the
 * unsubscribe link and the postal-address footer.
 */

const ORANGE = "#c9591f"; // --pm-orange in src/app/globals.css
const CREAM = "#F7F4EC";
const INK = "#3a332a";
const MUTED = "#6d6557";
const TONE = "#efe6d6";

/** The App Store listing: there are no universal links yet, so a site link opens Safari. */
export const APP_STORE_URL = "https://apps.apple.com/us/app/platemaps/id6808829983";

const SANS = `-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif`;
const SERIF = `Georgia,'Times New Roman',serif`;

export type BuiltEmail = { subject: string; html: string; text: string };

type Footer = { unsubscribeUrl: string; postalAddress: string };

function esc(s: string): string {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const para = (text: string, extra = "") =>
  `<p style="margin:0 0 16px 0;font-family:${SANS};font-size:16px;line-height:1.55;color:${INK};${extra}">${esc(text)}</p>`;

function shell(p: {
  title: string;
  kicker: string;
  preheader: string;
  body: string;
  ctaLabel: string;
  ctaUrl: string;
  sign?: string;
  footer: Footer;
}): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>${esc(p.title)}</title>
</head>
<body style="margin:0;padding:0;background-color:${CREAM};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${CREAM};font-size:1px;line-height:1px;">${esc(p.preheader)}&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${CREAM};">
<tr><td align="center" style="padding:28px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
<tr><td style="background-color:#ffffff;border-radius:16px;padding:32px 28px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td style="padding:0 0 22px 0;font-family:${SERIF};font-size:24px;font-weight:700;letter-spacing:-0.01em;color:#232019;">PlateMaps</td></tr>
<tr><td style="padding:0 0 6px 0;font-family:${SANS};font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:${ORANGE};">${esc(p.kicker)}</td></tr>
<tr><td style="padding:0 0 18px 0;font-family:${SERIF};font-size:28px;font-weight:700;line-height:1.2;letter-spacing:-0.01em;color:#232019;">${esc(p.title)}</td></tr>
<tr><td>
${p.body}
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 22px 0;">
<tr><td align="center" bgcolor="${ORANGE}" style="background-color:${ORANGE};border-radius:999px;"><a href="${esc(p.ctaUrl)}" style="display:inline-block;padding:14px 32px;font-family:${SANS};font-size:16px;font-weight:700;line-height:1;color:#ffffff;text-decoration:none;">${esc(p.ctaLabel)}</a></td></tr>
</table>
${para(p.sign ?? "Calvin, PlateMaps", "margin-bottom:0;")}
</td></tr>
</table>
</td></tr>
<tr><td align="center" style="padding:18px 12px 0 12px;font-family:${SANS};font-size:12px;line-height:1.6;color:${MUTED};">
${esc(p.footer.postalAddress)}<br>
<a href="${esc(p.footer.unsubscribeUrl)}" style="color:${MUTED};text-decoration:underline;">Unsubscribe</a>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`;
}

const textFooter = (f: Footer) => ["--", f.postalAddress, `Unsubscribe: ${f.unsubscribeUrl}`, ""];

// ---------------------------------------------------------------- welcome

export const WELCOME_SUBJECT = "Welcome to PlateMaps";

export function buildWelcomeEmail(p: { name?: string | null } & Footer): BuiltEmail {
  const first = (p.name ?? "").trim().split(/\s+/)[0] ?? "";
  const hello = first ? `Hey ${first}, thanks for joining PlateMaps.` : "Thanks for joining PlateMaps.";
  const lines = [
    "PlateMaps is a map of the dishes people in San Diego are actually eating, with real photos and real votes instead of star ratings.",
    "The next time you eat somewhere good, snap the plate and post it. It takes about ten seconds, and it helps the next person order the right thing.",
  ];
  const body = [para(hello, "font-weight:700;"), ...lines.map((l) => para(l))].join("\n");
  const html = shell({
    title: "Welcome to PlateMaps",
    kicker: "Glad you're here",
    preheader: "Thanks for joining. Post your first plate whenever you're ready.",
    body,
    ctaLabel: "Open PlateMaps",
    ctaUrl: APP_STORE_URL,
    footer: p,
  });
  const text = [hello, "", ...lines.flatMap((l) => [l, ""]), `Open PlateMaps: ${APP_STORE_URL}`, "", "Calvin, PlateMaps", "", ...textFooter(p)].join("\n");
  return { subject: WELCOME_SUBJECT, html, text };
}

// ----------------------------------------------------------------- weekly

export type DigestDish = {
  dish: string;
  restaurant: string;
  restaurantUrl: string;
  votes: number;
  /** Absolute https URL, present only when the author made the photo public. */
  photoUrl: string | null;
};

export type DigestData = { people: number; dishes: number; top: DigestDish[] };

export const WEEKLY_SUBJECT = "What's new on PlateMaps this week";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function buildWeeklyEmail(p: { data: DigestData } & Footer): BuiltEmail {
  const { people, dishes, top } = p.data;
  const summary = `${plural(people, "person", "people")} posted and ${plural(dishes, "dish", "dishes")} went on the map this week.`;

  const stat = (n: number, label: string) =>
    `<td width="50%" align="center" style="padding:14px 8px;background-color:${CREAM};border-radius:12px;">
<div style="font-family:'Courier New',Courier,monospace;font-size:30px;font-weight:700;line-height:1.1;color:${ORANGE};">${n}</div>
<div style="font-family:${SANS};font-size:13px;line-height:1.4;color:${INK};padding-top:2px;">${esc(label)}</div>
</td>`;
  const stats = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 26px 0;">
<tr>${stat(people, people === 1 ? "person posted" : "people posted")}<td width="8" style="font-size:0;">&nbsp;</td>${stat(dishes, dishes === 1 ? "dish on the map" : "dishes on the map")}</tr>
</table>`;

  const row = (d: DigestDish, i: number) => {
    const photo = d.photoUrl
      ? `<img src="${esc(d.photoUrl)}" width="84" height="84" alt="${esc(d.dish)}" style="display:block;width:84px;height:84px;border-radius:12px;object-fit:cover;background-color:${TONE};">`
      : `<div style="width:84px;height:84px;border-radius:12px;background-color:${TONE};font-size:0;line-height:0;">&nbsp;</div>`;
    return `<tr>
<td width="84" valign="top" style="padding:0 14px 16px 0;">${photo}</td>
<td valign="top" style="padding:0 0 16px 0;">
<div style="font-family:'Courier New',Courier,monospace;font-size:12px;color:${MUTED};">#${i + 1}</div>
<div style="font-family:${SERIF};font-size:18px;font-weight:700;line-height:1.25;color:#232019;">${esc(d.dish)}</div>
<div style="font-family:${SANS};font-size:14px;line-height:1.4;color:${INK};"><a href="${esc(d.restaurantUrl)}" style="color:${INK};text-decoration:underline;">${esc(d.restaurant)}</a></div>
<div style="font-family:'Courier New',Courier,monospace;font-size:13px;font-weight:700;color:${ORANGE};padding-top:3px;">${d.votes} ${d.votes === 1 ? "vote" : "votes"}</div>
</td></tr>`;
  };
  const topBlock =
    top.length > 0
      ? `<div style="font-family:${SANS};font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:${MUTED};margin:0 0 12px 0;">Top of the week</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${top.map(row).join("\n")}
</table>`
      : "";

  const outro = "Eaten somewhere good lately? Post it and see where it lands.";
  const html = shell({
    title: "This week on PlateMaps",
    kicker: "Your weekly look",
    preheader: summary,
    body: [para(summary, "margin-bottom:20px;"), stats, topBlock, para(outro, "margin-top:8px;")].join("\n"),
    ctaLabel: "Open PlateMaps",
    ctaUrl: APP_STORE_URL,
    footer: p,
  });
  const text = [
    "THIS WEEK ON PLATEMAPS",
    "",
    summary,
    "",
    ...(top.length > 0
      ? [
          "TOP OF THE WEEK",
          ...top.flatMap((d, i) => [`${i + 1}. ${d.dish} at ${d.restaurant} (${d.votes} ${d.votes === 1 ? "vote" : "votes"})`, `   ${d.restaurantUrl}`]),
          "",
        ]
      : []),
    outro,
    "",
    `Open PlateMaps: ${APP_STORE_URL}`,
    "",
    "Calvin, PlateMaps",
    "",
    ...textFooter(p),
  ].join("\n");
  return { subject: WEEKLY_SUBJECT, html, text };
}

// ------------------------------------------------------------- inactivity

export const INACTIVE_SUBJECT = "Eaten anything good lately?";

export function buildInactiveEmail(p: { hasPosted: boolean } & Footer): BuiltEmail {
  const lines = p.hasPosted
    ? [
        "You haven't posted on PlateMaps in a while.",
        "If you've had a plate worth remembering, snap it and post it. Your friends and the rest of San Diego will see what you're eating.",
      ]
    : [
        "You haven't posted your first plate yet.",
        "Next time you eat out, snap the dish and post it. It takes about ten seconds, and it puts the spot on the map.",
      ];
  const html = shell({
    title: p.hasPosted ? "Eaten anything good lately?" : "Your first plate is waiting",
    kicker: "A quick nudge",
    preheader: lines[0],
    body: lines.map((l) => para(l)).join("\n"),
    ctaLabel: "Post a plate",
    ctaUrl: APP_STORE_URL,
    footer: p,
  });
  const text = [...lines.flatMap((l) => [l, ""]), `Open PlateMaps: ${APP_STORE_URL}`, "", "Calvin, PlateMaps", "", ...textFooter(p)].join("\n");
  return { subject: INACTIVE_SUBJECT, html, text };
}
