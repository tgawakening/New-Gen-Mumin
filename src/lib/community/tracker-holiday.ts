/** Portal logging holiday only. Dates are inclusive and apply to the
 * tracker's existing calendar (Pakistan for Sunnah, learner-local for Fardh). */
export const TRACKER_HOLIDAY = {
  from: "2026-12-27",
  through: "2027-01-04",
  resumes: "2027-01-05",
} as const;

export function isTrackerHolidayDate(dayKey: string): boolean {
  return dayKey >= TRACKER_HOLIDAY.from && dayKey <= TRACKER_HOLIDAY.through;
}

export const TRACKER_HOLIDAY_MESSAGE = "Trackers are paused for the holidays through 4 January. Tracking resumes on 5 January 2027. No submissions or catch-up are required for the break. Existing records and points are safe. Continue your prayers and Sunnah habits without the pressure of logging them.";

export class TrackerHolidayError extends Error {
  constructor() {
    super(TRACKER_HOLIDAY_MESSAGE);
    this.name = "TrackerHolidayError";
  }
}
