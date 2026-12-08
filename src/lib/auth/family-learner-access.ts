import type { Prisma } from "@prisma/client";

/** Accept only recorded ownership; never match a child by name or contact text. */
export function familyLearnerAccess(user: { id: string; role: string }): Prisma.StudentProfileWhereInput {
  if (user.role === "STUDENT") return { userId: user.id, user: { status: "ACTIVE" } };
  if (user.role !== "PARENT") return { id: { in: [] } };
  return { user: { status: "ACTIVE" }, OR: [
    { parents: { some: { parent: { userId: user.id } } } },
    { enrollments: { some: { parent: { userId: user.id }, status: { in: ["ACTIVE", "CONFIRMED", "COMPLETED"] } } } },
    { registrationStudents: { some: { registration: { parentProfile: { userId: user.id }, status: { in: ["PAID", "CONVERTED"] } } } } },
  ] };
}
