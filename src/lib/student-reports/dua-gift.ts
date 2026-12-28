/** The shared, non-academic gift supplied for the May–December 2026 report
 * distribution. Keep it out of subsequent campaigns and academic revisions. */
export const DUA_GIFT_FILENAME = "GenM_Dua_Gift_Arabic_English_Urdu.pdf";
export const DUA_GIFT_SHA256 = "acc31233d688a4f532e133f0f62ded48658b1a67e13c40eb782d67b37fa22911";
export const DUA_GIFT_PAGES = 2;
type GiftTerm = { startDate: Date; endDate: Date };
const day = (date: Date) => new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit",
}).format(date);
export function isDuaGiftTerm(term: GiftTerm) {
  return day(term.startDate) === "2026-05-18" && day(term.endDate) === "2026-12-20";
}
export function duaGiftAttachment(campaignId: string, term: GiftTerm) {
  if (!isDuaGiftTerm(term)) return undefined;
  return {
    key: "dua-gift", label: "Dua gift", pages: DUA_GIFT_PAGES,
    description: "Arabic with English and Urdu translations · Double-sided A4",
    pdfPath: "/api/term-reporting/dua-gift?" + new URLSearchParams({ campaign: campaignId }),
  } as const;
}
