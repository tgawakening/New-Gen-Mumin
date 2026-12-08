import { familyLearnerAccess } from "@/lib/auth/family-learner-access";
import "server-only";
import { db } from "@/lib/db";
import { createReadOnlyRosterResolver } from "@/lib/live-classes/service";
export async function sharedJoinStudents(scheduleId: string, programId: string, user: { id: string; role: string }) {
  if (!["PARENT", "STUDENT"].includes(user.role)) return [];
  const roster = await createReadOnlyRosterResolver()(scheduleId);
  return db.studentProfile.findMany({
    where: { id: { in: roster }, ...familyLearnerAccess(user),
      enrollments: { some: { programId, status: { in: ["ACTIVE", "CONFIRMED", "COMPLETED"] } } },
    },
    select: { id: true, displayName: true, user: { select: { firstName: true, lastName: true } } },
    orderBy: { createdAt: "asc" },
  });
}
