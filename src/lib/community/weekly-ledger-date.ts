import { Prisma } from "@prisma/client";

// Keep the ledger timestamp for auditing/snapshot eligibility; only presentation uses the award week.
export const weeklyLedgerJoins = Prisma.sql`
  LEFT JOIN RecognitionAward weekly_award ON l.sourceType = 'RECOGNITION_MUMIN_OF_WEEK' AND weekly_award.id = l.sourceId
  LEFT JOIN ParentRecognitionAward mum_award ON l.sourceType IN ('PARENT_RECOGNITION_MUM_OF_WEEK', 'TEACHER_WEEKLY_CERTIFICATE') AND mum_award.id = l.sourceId
`;
export const weeklyLedgerDate = Prisma.sql`COALESCE(
  CASE WHEN DAYOFWEEK(weekly_award.featuredWeek) = 2 THEN CONVERT_TZ(CONCAT(weekly_award.featuredWeek, ' 00:00:00'), '+05:00', '+00:00') END,
  CASE WHEN DAYOFWEEK(mum_award.featuredWeek) = 2 THEN CONVERT_TZ(CONCAT(mum_award.featuredWeek, ' 00:00:00'), '+05:00', '+00:00') END,
  l.awardedAt
)`;
