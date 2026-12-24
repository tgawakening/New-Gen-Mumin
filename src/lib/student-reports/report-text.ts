import { reportFontMetrics } from "./font-metrics";
import { unicodeMetrics } from "./unicode-metrics";

type MainFont = keyof typeof reportFontMetrics;
export type ReportFont = MainFont | "unicode";

/** jsPDF uses a BMP font encoder. The embedded subset includes the observed
 * supplementary laughing-face glyph at U+E000. Variation selectors are
 * presentation hints, not visible characters. Stored teacher text is unchanged. */
export function printableText(text: string) {
  return text.normalize("NFC").replace(/[\uFE0E\uFE0F]/gu, "").replace(/\u{1F602}/gu, "\uE000").replace(/\u00A0/gu, " ");
}
export function fontFor(text:string, preferred: ReportFont): ReportFont {
  if(preferred==="unicode")return preferred;
  return Array.from(printableText(text)).some(char=>!/\s/u.test(char)&&reportFontMetrics[preferred].widths[char.codePointAt(0)!]===undefined) ? "unicode" : preferred;
}
export function textMetrics(font:ReportFont) {
  return font==="unicode"?unicodeMetrics:reportFontMetrics[font];
}
export function unsupportedReportText(value?:string) {
  return !!value && printableText(value).split(/\r?\n/u).some(line=>{
    const metrics=textMetrics(fontFor(line,"regular"));
    return Array.from(line).some(char=>!/\s/u.test(char)&&metrics.widths[char.codePointAt(0)!]===undefined);
  });
}
