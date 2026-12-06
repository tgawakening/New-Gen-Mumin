/** Weekly certificates belong to their selected week, regardless of upload date. */
export function recognitionDate(award: { featuredWeek?: string | null; awardedAt: Date }): Date {
  const week = award.featuredWeek;
  if (week && /^20\d{2}-\d{2}-\d{2}$/.test(week)) {
    const date = new Date(`${week}T00:00:00Z`);
    if (!Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === week && date.getUTCDay() === 1) {
      return new Date(`${week}T00:00:00+05:00`);
    }
  }
  return award.awardedAt;
}

export function newestRecognitionFirst<T extends { id: string; featuredWeek?: string | null; awardedAt: Date }>(a: T, b: T): number {
  return recognitionDate(b).getTime() - recognitionDate(a).getTime()
    || b.awardedAt.getTime() - a.awardedAt.getTime() || b.id.localeCompare(a.id);
}
