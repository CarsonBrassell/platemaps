/**
 * Pasta or noodles. The scorers gave one "Pasta, noodles" strength; the wheel keeps them apart because
 * they are different tastes (Calvin, 2026-12-11: likes pho and pad thai, does not like pasta much).
 * The dish's own name decides first, then the restaurant's cuisine, then the description.
 */
const PASTA =
  /\b(pastas?|spaghett\w*|bucatini|penne|rigatoni|fettuc+in\w*|linguin\w*|tagliatell\w*|pappardell\w*|raviol\w*|tortell\w*|gnocch\w*|lasagn\w*|macaroni|mac\b|orzo|ziti|cavatelli|cavatappi|orecchiette|fusilli|farfalle|capellini|angel hair|carbonara|bolognese|alfredo|cacio e pepe|manicotti|cannelloni|agnolotti|gemelli|campanelle|radiatori|mafald\w*|rotini|rotelle|conchiglie|stuffed shells|paccheri|tagliolini|strozzapreti|casarecce|trofie|pici|ditalini|pastina|fideo|sopa seca|stroganoff|spaetzle|spatzle|kugel|puttanesca|arrabb?iata|amatriciana|primavera|scampi|marinara|pomodoro|vodka sauce|alla vodka|aglio e olio|vongole|pesto|ragu|parm(?:esan|igiana)?|butter(?:ed)? noodles?|noodles? (?:&|and|with|w\/) butter)\b/i;
const NOODLE =
  /\b(noodles?|pho|phở|ramen|udon|soba|somen|pad thai|pad see ?ew|pad kee ?mao|pad woon ?sen|lo mein|chow mein|chow fun|ho fun|mei fun|mai fun|pancit|japchae|jap chae|laksa|vermicelli|bun bo|bún|bun cha|bun thit|bun rieu|hu tieu|hủ tiếu|banh canh|mi quang|mì|dan dan|yakisoba|yaki udon|khao soi|naengmyeon|jjajang\w*|jjamppong|champong|tsukemen|tantanmen|tan tan|shoyu|tonkotsu|miso ramen|saimin|wonton mein|lai fun|mee goreng|mie goreng|char kway teow|kway teow|rad na|lad na|boat noodle|kuay teow|tom yum noodle|glass noodle|cellophane|rice stick|sukiyaki|nabeyaki|zaru|hiyashi|biang|liangpi|lamian|la mian|shirataki|misua|sotanghon|bihon|canton|lomi|mami|chapchae|ramyun|ramyeon|kalguksu|guksu)\b/i;
const ASIAN = /\bpho\b|ph\u1edf|vietnam|japan|chinese|thai|asian|korea|ramen|sushi|noodle|filipino|indones|malay|taiwan|cambod|lao|burm|hawai|poke|indian|nepal|himalay|mongol|dim sum|szechuan|sichuan|cantonese/i;
const ITALIAN = /ital|pizza/i;

export function isPasta(name: string, cuisine?: string | null, description?: string | null, section?: string | null): boolean {
  const n = name || "", p = PASTA.test(n), o = NOODLE.test(n);
  if (p !== o) return p;
  const c = cuisine || "";
  if (ITALIAN.test(c)) return true;
  if (ASIAN.test(c)) return false;
  const rest = (section || "") + " " + (description || ""), p2 = PASTA.test(rest), o2 = NOODLE.test(rest);
  if (p2 !== o2) return p2;
  return true;
}
