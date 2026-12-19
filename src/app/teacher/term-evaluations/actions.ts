"use server";

import { getCurrentSession } from "@/lib/auth/session";
import { saveTeacherEvaluation } from "@/lib/term-evaluations/service";

export async function updateTermEvaluation(input: Parameters<typeof saveTeacherEvaluation>[1]) {
  const session = await getCurrentSession();
  if (session?.user.role !== "TEACHER") return { error: "Sign in as a teacher to save an evaluation." };
  if (!input || typeof input.campaignId !== "string" || typeof input.key !== "string" || !Number.isSafeInteger(input.version) ||
    !["draft", "submit", "withdraw"].includes(input.action)) return { error: "Invalid evaluation update." };
  try {
    return { result: await saveTeacherEvaluation(session.user.id, input) };
  } catch (error) {
    if (error instanceof Error && !error.name.startsWith("Prisma")) return { error: error.message };
    console.error("Term evaluation save failed", error);
    return { error: "Could not save the evaluation. Try again." };
  }
}
