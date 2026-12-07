import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { weeklyLedgerDate, weeklyLedgerJoins } from "./weekly-ledger-date";

/** Certificate shares belong to their award week, including in period totals.
 * The immutable posting timestamp still controls snapshot eligibility. */
export async function readPointPeriodTotals(since: Date, asOf: Date) {
  const rows = await db.$queryRaw<Array<{ studentId: string; points: number | bigint; entries: number | bigint }>>(Prisma.sql`
    SELECT l.studentId, SUM(l.points) AS points, COUNT(*) AS entries
    FROM HousePointLedger l ${weeklyLedgerJoins}
    WHERE l.awardedAt <= ${asOf} AND ${weeklyLedgerDate} >= ${since} AND ${weeklyLedgerDate} <= ${asOf}
    GROUP BY l.studentId
  `);
  return rows.map(row => ({ studentId: row.studentId, points: Number(row.points), entries: Number(row.entries) }));
}
