/** Tracker windows use the same Pakistan calendar as daily submissions. */
export function trackerMonthWindow(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("Choose a valid tracker month.");
  const [year, number] = month.split("-").map(Number);
  if (year < 2000 || year > 9998) throw new Error("Choose a valid tracker year.");
  return {
    opensAt: new Date(`${month}-01T00:00:00+05:00`),
    closesAt: new Date(Date.UTC(year, number, 1) - 5 * 3600000 - 1),
  };
}
export function currentTrackerMonth(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit" }).format(now);
}
