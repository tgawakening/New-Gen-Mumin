import { PrismaClient } from '@prisma/client';
import { certificateCreditReport } from './lib/certificate-credit-audit.mjs';

// Read-only: no publication, point awards, notifications or emails.
const raw = process.env.APP_DATABASE_URL || process.env.GEN_MUMIN_DATABASE_URL || process.env.DATABASE_URL;
if (!raw) throw new Error('Run this read-only check in the DigitalOcean App Platform console. Do not paste database credentials.');
const url = raw.trim().replace(/^["']|["']$/g, '').replace(/ssl-mode=REQUIRED/gi, 'sslaccept=accept_invalid_certs');
const db = new PrismaClient({ datasources: { db: { url } } });
try {
  const [mumin, mum] = await Promise.all([
    db.recognitionAward.findMany({ where: { badgeKey: 'MUMIN_OF_WEEK' }, select: { id: true, studentId: true, secondStudentId: true, additionalRecipients: { select: { studentId: true } }, featuredWeek: true, isPublic: true, revokedAt: true, awardedAt: true } }),
    db.parentRecognitionAward.findMany({ where: { badgeKey: 'MUM_OF_WEEK', parentId: { not: null } }, select: { id: true, parentId: true, pointsStudentId: true, featuredWeek: true, isPublic: true, revokedAt: true, awardedAt: true } }),
  ]);
  const ids = [...mumin, ...mum].map(award => award.id);
  const [credits, families] = await Promise.all([
    db.housePointLedger.findMany({ where: { sourceId: { in: ids }, sourceType: { in: ['RECOGNITION_MUMIN_OF_WEEK', 'PARENT_RECOGNITION_MUM_OF_WEEK'] } }, select: { sourceId: true, sourceType: true, studentId: true, houseId: true, points: true, awardedAt: true } }),
    db.parentProfile.findMany({ where: { id: { in: mum.map(award => award.parentId) } }, select: { id: true,
      students: { select: { studentId: true } },
      enrollments: { where: { status: { in: ['CONFIRMED','ACTIVE','COMPLETED'] } }, select: { studentId: true } },
      registrations: { where: { status: { in: ['PAID','CONVERTED'] } }, select: { students: { select: { studentProfileId: true } } } },
    } }),
  ]);
  const familyChildren = new Map(families.map(parent => [parent.id, [...new Set([
    ...parent.students.map(child => child.studentId), ...parent.enrollments.map(child => child.studentId),
    ...parent.registrations.flatMap(registration => registration.students.map(child => child.studentProfileId)),
  ].filter(Boolean))]]));
  const studentIds = [...new Set([...mumin.flatMap(award => [award.studentId, award.secondStudentId, ...award.additionalRecipients.map(row => row.studentId)].filter(Boolean)),
    ...mum.map(award => award.pointsStudentId).filter(Boolean), ...credits.map(row => row.studentId), ...[...familyChildren.values()].flat()])];
  const students = await db.studentProfile.findMany({ where: { id: { in: studentIds } }, select: { id: true, houseMembership: { select: { qabilaGroup: true, houseId: true } } } });
  const awards = [...mumin, ...mum].map(award => certificateCreditReport(award, credits, students, 'parentId' in award ? familyChildren.get(award.parentId) ?? [] : []))
    .sort((a,b) => (b.featuredWeek || b.awardedAt.toISOString()).localeCompare(a.featuredWeek || a.awardedAt.toISOString()));
  console.log(JSON.stringify({ mode: 'read-only', scope: 'All weekly certificates; Mum expectations use current recorded family ownership. Review historical family changes before any correction.',
    summary: { certificates: awards.length, issues: awards.filter(award => award.status !== 'OK').length }, awards }, null, 2));
} catch {
  console.error('Certificate check failed. Verify the deployment, database connection and migrations in App Platform. No records were changed.');
  process.exitCode = 1;
} finally { await db.$disconnect(); }
