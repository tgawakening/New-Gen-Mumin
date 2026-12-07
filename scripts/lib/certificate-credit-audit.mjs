import { canonicalQabilaName } from "../../src/lib/community/qabilas.ts";
// Pure, read-only reconciliation report. No record is repaired or republished here.
export function certificateCreditReport(award, credits, students, parentChildIds = []) {
  const parent = 'parentId' in award;
  const sourceType = parent ? 'PARENT_RECOGNITION_MUM_OF_WEEK' : 'RECOGNITION_MUMIN_OF_WEEK';
  const ledger = credits.filter(row => row.sourceId === award.id && row.sourceType === sourceType);
  const ids = [...new Set(parent ? parentChildIds.length ? parentChildIds : [award.pointsStudentId].filter(Boolean)
    : [award.studentId, award.secondStudentId, ...(award.additionalRecipients ?? []).map(row => row.studentId)].filter(Boolean))].sort();
  const published = award.isPublic && !award.revokedAt;
  const student = id => students.find(student => student.id === id);
  const unassigned = published ? ids.filter(id => !canonicalQabilaName(student(id)?.houseMembership?.qabilaGroup)) : [];
  const expectedShares = published ? ids.map((id, index) => ({ studentId: id, houseId: student(id)?.houseMembership?.houseId ?? null,
    qabila: canonicalQabilaName(student(id)?.houseMembership?.qabilaGroup),
    points: Math.floor(150 / ids.length) + (index < 150 % ids.length ? 1 : 0) })) : [];
  const expectedPoints = published ? 150 : 0;
  const recordedPoints = ledger.reduce((sum, row) => sum + row.points, 0);
  const distributionMatches = expectedShares.every(share => ledger.filter(row => row.studentId === share.studentId && row.houseId === share.houseId).reduce((sum, row) => sum + row.points, 0) === share.points)
    && ledger.every(row => expectedShares.some(share => share.studentId === row.studentId && share.houseId === row.houseId));
  const byQabila = [...new Set(expectedShares.map(share => share.qabila))].map(qabila => ({ qabila,
    points: expectedShares.filter(share => share.qabila === qabila).reduce((sum, share) => sum + share.points, 0) }));
  return { awardId: award.id, featuredWeek: award.featuredWeek ?? null, awardedAt: award.awardedAt, expectedPoints, recordedPoints,
    status: published && !ids.length ? 'UNRESOLVED_FAMILY' : unassigned.length ? 'UNASSIGNED_CHILD'
      : recordedPoints === expectedPoints && distributionMatches ? 'OK' : published ? 'CREDIT_MISMATCH' : 'PRIVATE_OR_REVOKED_HAS_CREDIT',
    expectedShares, byQabila, unassigned, credits: ledger };
}
