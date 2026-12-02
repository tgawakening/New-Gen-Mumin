import "server-only";
import { db } from "@/lib/db";
import { currentTrackerMonth, trackerMonthWindow } from "./tracker-month";

const prefix = "__SUNNAH_TRACKER__:";
/** Reuse the latest published checklist; preserve every older month and its points.
 * The programme lock prevents two families creating duplicate monthly trackers.
 * Draft, archived, global and not-yet-open templates are never republished. */
export async function ensureCurrentSunnahTrackers(programIds: string[], now = new Date()) {
  const window = trackerMonthWindow(currentTrackerMonth(now));
  for (const programId of [...new Set(programIds)].sort()) {
    await db.$transaction(async tx => {
      const program = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM Program WHERE id = ${programId} FOR UPDATE`;
      if (!program.length) return;
      const trackers = await tx.mission.findMany({
        where: { programId, kind: "DAILY", status: "PUBLISHED", description: { startsWith: prefix }, OR: [{ opensAt: null }, { opensAt: { lte: now } }] },
        orderBy: [{ closesAt: "desc" }, { createdAt: "desc" }],
        include: { questions: { orderBy: { sortOrder: "asc" } } },
      });
      if (trackers.some(tracker => !tracker.closesAt || tracker.closesAt >= now)) return;
      const previous = trackers.find(tracker => tracker.questions.length && tracker.closesAt && tracker.closesAt < window.opensAt);
      if (!previous) return;
      await tx.mission.create({ data: {
        programId, title: previous.title, description: previous.description,
        kind: "DAILY", status: "PUBLISHED", basePoints: previous.basePoints, ...window,
        questions: { create: previous.questions.map(question => ({
          prompt: question.prompt, type: question.type, points: question.points, sortOrder: question.sortOrder,
          ...(question.answerKey == null ? {} : { answerKey: question.answerKey }),
          ...(question.meta == null ? {} : { meta: question.meta }),
        })) },
      } });
    });
  }
}
