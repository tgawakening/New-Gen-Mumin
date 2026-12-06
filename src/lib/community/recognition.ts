import { weeklyCertificateTitle } from "./certificate-group-display";
import { newestRecognitionFirst } from "@/lib/community/recognition-date";
import { saveWeeklyRecognition } from "@/lib/community/weekly-recognition-save";
import "server-only";

import { saveCharacterRecognition } from "@/lib/community/character-recognition-save";
import { BADGE_POINT_BONUSES } from "@/lib/community/recognition-points";

import { db } from "@/lib/db";
import { awardHousePointsOnce } from "@/lib/community/point-awards";
import { ensureStudentHouseMembership, getRecentHousePointEvents } from "@/lib/community/house-points";
import { qabilaProfile } from "@/lib/community/qabilas";
import { sendRecognitionEarnedEmail } from "@/lib/email/notifications";
import { notifyRosterTeachersOfAward } from "@/lib/teacher/recognition-roster";

export const RECOGNITION_LEVELS = [
  { key: "ROOKIE", title: "Rookie Mumin", min: 0 },
  { key: "RISING", title: "Rising Mumin", min: 200 },
  { key: "MUJAHID", title: "Mujahid of Good", min: 500 },
  { key: "CHAMPION", title: "Qabila Champion", min: 800 },
  { key: "ELITE", title: "Mumin Elite", min: 1000 },
] as const;

export const CHARACTER_BADGES = [
  { key: "MUMIN_OF_WEEK", title: "Mumin of the Week", category: "WEEKLY_CHARACTER", description: "Recognises exceptional character, effort, service, or growth observed this week." },
  { key: "RELIABLE", title: "The Reliable One", category: "RELIABILITY", description: "Shows up and can be counted on." },
  { key: "HELPER", title: "The Helper", category: "SERVICE", description: "Helps others with kindness and sincerity." },
  { key: "COURAGEOUS", title: "The Courageous One", category: "COURAGE", description: "Does what is right even when it is difficult." },
  { key: "SEEKER", title: "The Seeker", category: "KNOWLEDGE", description: "Actively learns, researches, and asks thoughtful questions." },
  { key: "NOTICER", title: "The Noticer", category: "SERVICE", description: "Notices who needs help and responds." },
  { key: "TRUTH_TELLER", title: "The Truth-Teller", category: "CHARACTER", description: "Practises honesty with courage and humility." },
  { key: "CONSISTENT", title: "The Consistent One", category: "CONSISTENCY", description: "Maintains a beneficial practice over time." },
  { key: "LEADER", title: "The Leader", category: "LEADERSHIP", description: "Helps other people succeed." },
  { key: "HOUSE_BUILDER", title: "Qabila Builder", category: "ALLIANCE", description: "Makes another Qabila stronger through service." },
  { key: "ALLIANCE_CHAMPION", title: "Alliance Champion", category: "ALLIANCE", description: "Demonstrates exceptional cross-Qabila cooperation." },
] as const;

export const HOUSE_UNLOCKS = [
  { milestone: 100, title: "Mystery reward", description: "A small House surprise is ready." },
  { milestone: 250, title: "Qabila badge", description: "A shared Qabila achievement badge is unlocked." },
  { milestone: 500, title: "Special Qabila challenge", description: "The Qabila can enter a special team challenge." },
  { milestone: 750, title: "Custom Qabila poster", description: "A custom House poster is unlocked." },
  { milestone: 1000, title: "Qabila celebration", description: "The whole Qabila has earned a celebration." },
  { milestone: 2000, title: "Special experience", description: "A major shared Qabila experience is unlocked." },
] as const;

export function recognitionLevel(points: number) {
  return [...RECOGNITION_LEVELS].reverse().find((level) => points >= level.min) ?? RECOGNITION_LEVELS[0];
}

async function alertRosterTeachers(input: Parameters<typeof notifyRosterTeachersOfAward>[0]) {
  try { await notifyRosterTeachersOfAward(input); }
  catch (error) { console.error("Teacher recognition alert failed; the award remains saved and delivery will be retried on recognition sync.", error); }
}

export async function awardRecognition(input: {
  studentId: string; badgeKey: string; evidence: string; awardedByUserId?: string; recipientName?: string; groupName?: string | null; secondStudentId?: string; additionalStudentIds?: string[]; certificateKind?: "boy" | "girl";
  sourceType: string; sourceId: string; pointsBonus?: number; featuredWeek?: string; beneficiaryStudentId?: string;
}) {
  const definition = CHARACTER_BADGES.find((badge) => badge.key === input.badgeKey);
  if (!definition) throw new Error("Choose an approved character badge.");
  const isCrossHouseBadge = ["HOUSE_BUILDER", "ALLIANCE_CHAMPION"].includes(definition.key);
  if (isCrossHouseBadge && !input.beneficiaryStudentId) throw new Error("Choose the learner from another Qabila who benefited from this action.");

  input = { ...input, pointsBonus: definition.key === "MUMIN_OF_WEEK" ? 150 : input.pointsBonus ?? BADGE_POINT_BONUSES[definition.key] ?? 10 };
  const recipientName = input.recipientName?.trim().replace(/\s+/g, " ").slice(0, input.secondStudentId ? 170 : 80) || undefined;
  let award;
  if (definition.key === "MUMIN_OF_WEEK") {
    const ids = [input.studentId, ...(input.secondStudentId ? [input.secondStudentId] : []), ...(input.additionalStudentIds ?? [])];
    if (ids.length > 20 || new Set(ids).size !== ids.length || ((input.additionalStudentIds?.length ?? 0) > 0 && !input.secondStudentId)) throw new Error("Choose up to 20 different children.");
    input = { ...input, pointsBonus: 150 };
    const weeklyTitle = weeklyCertificateTitle(input.certificateKind, ids.length);
    const membership = await ensureStudentHouseMembership(input.studentId);
    const saved = await saveWeeklyRecognition({ studentId: input.studentId, badgeKey: definition.key, title: weeklyTitle, category: definition.category, description: definition.description, evidence: input.evidence, recipientName, groupName: input.groupName, secondStudentId: input.secondStudentId, certificateKind: input.certificateKind, awardedByUserId: input.awardedByUserId, sourceType: input.sourceType, sourceId: input.sourceId, featuredWeek: input.featuredWeek, isPublic: false }, membership.houseId, input.additionalStudentIds);
    return saved.award;
  } else {
    const membership = await ensureStudentHouseMembership(input.studentId);
    const saved = await saveCharacterRecognition({ studentId: input.studentId, badgeKey: definition.key, title: definition.title, category: definition.category, description: definition.description, evidence: input.evidence, awardedByUserId: input.awardedByUserId, sourceType: input.sourceType, sourceId: input.sourceId, pointsBonus: input.pointsBonus, featuredWeek: input.featuredWeek, beneficiaryStudentId: input.beneficiaryStudentId }, membership.houseId);
    award = saved.award;
    if (saved.existing) { await alertRosterTeachers(saved.award); return saved.award; }
  }

  if (input.beneficiaryStudentId && isCrossHouseBadge) {
    const otherBonus = definition.key === "ALLIANCE_CHAMPION" ? 30 : 20;
    await awardHousePointsOnce({ studentId: input.beneficiaryStudentId, points: otherBonus, reason: `${definition.title}: another Qabila helped this learner`, sourceType: "CROSS_HOUSE_" + definition.key, sourceId: award.id, notificationHref: "/student/rewards" });
  }
  const student = await db.studentProfile.findUnique({ where: { id: input.studentId }, include: { user: true, houseMembership: true, parents: { include: { parent: { include: { user: true } } } } } });
  if (student) {
    const studentName = student.displayName || `${student.user.firstName} ${student.user.lastName ?? ""}`.trim();
    await alertRosterTeachers({ id: award.id, studentId: student.id, studentName, badgeKey: definition.key, title: definition.title, evidence: input.evidence });
    const certificateHref = `/certificates/${award.certificateCode}`;
    const isWeeklyCertificate = Boolean(input.featuredWeek);
    const recipients = [
      { userId: student.userId, email: student.user.email, name: studentName, href: isWeeklyCertificate ? certificateHref : "/student/rewards" },
      ...student.parents.map((link) => ({ userId: link.parent.userId, email: link.parent.user.email, name: `${link.parent.user.firstName} ${link.parent.user.lastName ?? ""}`.trim(), href: isWeeklyCertificate ? certificateHref : `/parent/rewards?child=${student.id}` })),
    ];
    await db.notification.createMany({ data: recipients.map((recipient) => ({
      userId: recipient.userId,
      title: isWeeklyCertificate ? "Mumin of the Week certificate awarded!" : "Character recognition earned!",
      body: isWeeklyCertificate ? `${studentName} is Mumin of the Week: ${input.evidence}` : `${definition.title}: ${input.evidence}`,
      href: recipient.href,
    })) });
    const emailRecipients = recipients.filter((recipient) => !recipient.email.toLowerCase().endsWith("@genmumin.local"));
    await Promise.allSettled(emailRecipients.map((recipient) => sendRecognitionEarnedEmail({ toEmail: recipient.email, recipientName: recipient.name || recipient.email, studentName, badgeTitle: definition.title, evidence: input.evidence, pointsBonus: input.pointsBonus ?? 0, rewardsPath: recipient.href })));
    const qabilaName = student.houseMembership?.qabilaGroup || "Unassigned Qabila";
    const admins = await db.user.findMany({ where: { role: "ADMIN", status: "ACTIVE" }, select: { id: true } });
    if (admins.length) {
      await db.notification.createMany({
        data: admins.map((admin) => ({
          userId: admin.id,
          title: `Qabila recognition awarded · ${qabilaName}`,
          body: `${studentName} earned ${definition.title}${input.sourceType === "AUTOMATIC" ? " automatically" : ""}: ${input.evidence}`,
          href: `/admin/rewards?qabila=${encodeURIComponent(qabilaName)}&award=${award.id}`,
        })),
      });
    }
  }
  return award;
}

export async function syncAutomaticRecognition(studentId: string) {
  const rows = await db.housePointLedger.findMany({
    where: { studentId, points: { gt: 0 }, sourceType: { in: ["ATTENDANCE_ON_TIME", "SUNNAH_DAILY", "HOMEWORK_SUBMITTED"] } },
    select: { sourceType: true, sourceId: true },
  });
  const uniqueSources = new Map<string, Set<string>>();
  for (const row of rows) {
    const sources = uniqueSources.get(row.sourceType) ?? new Set<string>();
    sources.add(row.sourceId ?? "");
    uniqueSources.set(row.sourceType, sources);
  }
  const rules = [
    { badgeKey: "RELIABLE", met: (uniqueSources.get("ATTENDANCE_ON_TIME")?.size ?? 0) >= 4, evidence: "Joined at least four live classes on time." },
    { badgeKey: "CONSISTENT", met: (uniqueSources.get("SUNNAH_DAILY")?.size ?? 0) >= 7, evidence: "Completed seven daily Sunnah tracker submissions." },
    { badgeKey: "SEEKER", met: (uniqueSources.get("HOMEWORK_SUBMITTED")?.size ?? 0) >= 3, evidence: "Submitted at least three learning assignments." },
  ];
  for (const rule of rules) if (rule.met) await awardRecognition({ studentId, badgeKey: rule.badgeKey, evidence: rule.evidence, sourceType: "AUTOMATIC", sourceId: rule.badgeKey });
}
export async function getRecognitionDashboard(studentId: string) {
  await syncAutomaticRecognition(studentId);
  const membership = await ensureStudentHouseMembership(studentId);
  const qabilaMembers = membership.qabilaGroup
    ? await db.houseMembership.findMany({ where: { qabilaGroup: membership.qabilaGroup }, select: { studentId: true } })
    : [];
  const collectiveStudentIds = qabilaMembers.length ? qabilaMembers.map((item) => item.studentId) : [studentId];
  const [student, awards, studentPoints, housePoints, activity, pointRows] = await Promise.all([
    db.studentProfile.findUnique({ where: { id: studentId }, include: { user: true, registrationStudents: { orderBy: { createdAt: "desc" }, select: { firstName: true, lastName: true, displayName: true, gender: true } } } }),
    db.recognitionAward.findMany({ where: { OR: [{ studentId }, { secondStudentId: studentId }, { additionalRecipients: { some: { studentId: studentId } } }], isPublic: true, revokedAt: null }, orderBy: { awardedAt: "desc" } }),
    db.housePointLedger.aggregate({ where: { studentId }, _sum: { points: true } }),
    db.housePointLedger.aggregate({ where: { studentId: { in: collectiveStudentIds } }, _sum: { points: true } }),
    getRecentHousePointEvents(membership.houseId, 8, membership.qabilaGroup),
    db.housePointLedger.findMany({ where: { studentId }, select: { id: true, sourceType: true, points: true, reason: true, awardedAt: true }, orderBy: [{ awardedAt: "desc" }, { id: "desc" }] }),
  ]);
  const total = studentPoints._sum.points ?? 0;
  const collective = housePoints._sum.points ?? 0;
  const level = recognitionLevel(total);
  const nextLevel = RECOGNITION_LEVELS.find((entry) => entry.min > total) ?? null;
  const identityKey = (value?: string | null) => (value ?? "").toLowerCase().replace(/\b(parent|student)\b/gu, "").replace(/[^a-z0-9]+/gu, "");
  const profileNames = student
    ? [student.displayName, `${student.user.firstName} ${student.user.lastName ?? ""}`].map(identityKey).filter(Boolean)
    : [];
  const matchingRegistration = student?.registrationStudents.find((entry) => {
    const registrationNames = [entry.displayName, `${entry.firstName} ${entry.lastName ?? ""}`, entry.firstName].map(identityKey).filter(Boolean);
    return registrationNames.some((entryName) => profileNames.some((profileName) => entryName === profileName || (entryName.length > 3 && profileName.includes(entryName))));
  });
  const linkedGenders = [...new Set((student?.registrationStudents ?? []).map((entry) => entry.gender?.trim()).filter(Boolean))];
  const qabilaGender = qabilaProfile(membership.qabilaGroup)?.gender === "GIRLS" ? "Girl" : qabilaProfile(membership.qabilaGroup)?.gender === "BOYS" ? "Boy" : null;
  const resolvedGender = qabilaGender ?? matchingRegistration?.gender ?? (linkedGenders.length === 1 ? linkedGenders[0] : null);
  const nextUnlock = HOUSE_UNLOCKS.find((entry) => entry.milestone > collective) ?? null;
  for (const unlock of HOUSE_UNLOCKS.filter((entry) => collective >= entry.milestone)) await db.houseUnlock.upsert({ where: { houseId_milestone: { houseId: membership.houseId, milestone: unlock.milestone } }, create: { houseId: membership.houseId, ...unlock, unlockedAt: new Date() }, update: {} });
  const unlocks = await db.houseUnlock.findMany({ where: { houseId: membership.houseId }, orderBy: { milestone: "asc" } });
  const pointBreakdown = { attendance: 0, sunnah: 0, homework: 0, recognition: 0, quizzes: 0, other: 0 };
  for (const row of pointRows) {
    const key: keyof typeof pointBreakdown = row.sourceType.includes("ATTENDANCE") ? "attendance" : row.sourceType.includes("SUNNAH") ? "sunnah" : row.sourceType.includes("HOMEWORK") ? "homework" : row.sourceType.includes("RECOGNITION") || row.sourceType.includes("CROSS_HOUSE") ? "recognition" : row.sourceType.includes("QUIZ") ? "quizzes" : "other";
    pointBreakdown[key] += row.points;
  }
  return { student, resolvedGender, membership, awards: [...awards].sort(newestRecognitionFirst), total, collective, level, nextLevel, nextUnlock, unlocks, pointBreakdown, pointsHistory: pointRows, activity, badgeDefinitions: CHARACTER_BADGES, recognitionLevels: RECOGNITION_LEVELS };
}
