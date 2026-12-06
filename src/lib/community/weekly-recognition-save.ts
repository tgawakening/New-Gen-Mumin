import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";

// A weekly certificate and its credit must commit together. The ledger's unique
// student/source key makes retries safe, including repair of an older partial save.
export async function saveWeeklyRecognition(data: Prisma.RecognitionAwardUncheckedCreateInput, houseId: string, additionalStudentIds: string[] = []) {
  return db.$transaction(async tx => {
    const where = { studentId_badgeKey_sourceType_sourceId: {
      studentId: data.studentId, badgeKey: data.badgeKey,
      sourceType: data.sourceType, sourceId: data.sourceId,
    } };
    const previous = await tx.recognitionAward.findUnique({ where, include: { additionalRecipients: true } });
    if (previous && (previous.secondStudentId ?? null) !== (data.secondStudentId ?? null)) throw new Error("This certificate already has different recipients.");
    const additional = [...additionalStudentIds].sort();
    if (new Set(additional).size !== additional.length || additional.some(id => id === data.studentId || id === data.secondStudentId) || additional.length > 18 || (additional.length && !data.secondStudentId)) throw new Error("Choose distinct certificate recipients.");
    if (previous && JSON.stringify((previous.additionalRecipients ?? []).map(recipient => recipient.studentId).sort()) !== JSON.stringify(additional)) throw new Error("This certificate already has different recipients.");
    const award = await tx.recognitionAward.upsert({ where, create: { ...data, pointsBonus: 150 }, update: { title: data.title, ...(data.groupName !== undefined ? { groupName: data.groupName } : {}), ...(data.recipientName ? { recipientName: data.recipientName } : {}), ...(data.certificateKind ? { certificateKind: data.certificateKind } : {}) } });
    if (additional.length) await tx.recognitionAwardRecipient.createMany({ data: additional.map(studentId => ({ awardId: award.id, studentId })), skipDuplicates: true });
    if (award.isPublic && !award.revokedAt && !award.secondStudentId) {
      await tx.housePointLedger.createMany({ data: [{
        studentId: award.studentId, houseId, points: 150,
        sourceType: "RECOGNITION_MUMIN_OF_WEEK", sourceId: award.id,
        reason: (award.title + ": " + (award.evidence ?? "Weekly character recognition")).slice(0, 191),
        awardedAt: award.awardedAt,
      }], skipDuplicates: true });
    }
    return { award, existing: Boolean(previous) };
  });
}
