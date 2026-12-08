import "server-only";
import { loadOptionalDashboardSection } from "./optional-section";

/** Optional panels must never decide whether the student's timetable can render. */
export async function loadStudentHomeExtras<N, Q, M, C, A>(load: {
  reminders: () => Promise<unknown>; notifications: () => Promise<N>; quizzes: () => Promise<Q>;
  quest: () => Promise<M>; community: () => Promise<C>; recognition: () => Promise<A>;
}) {
  const [reminders, notifications, quizzes, quest, community, recognition] = await Promise.all([
    loadOptionalDashboardSection("student reminders", load.reminders, null),
    loadOptionalDashboardSection("student notifications", load.notifications, null),
    loadOptionalDashboardSection("student live quizzes", load.quizzes, null),
    loadOptionalDashboardSection("student points and missions", load.quest, null),
    loadOptionalDashboardSection("student community", load.community, null),
    loadOptionalDashboardSection("student recognition", load.recognition, null),
  ]);
  return { notifications: notifications.data, quizzes: quizzes.data, quest: quest.data,
    community: community.data, recognition: recognition.data,
    unavailable: [reminders, notifications, quizzes, quest, community, recognition].some(section => section.unavailable) };
}
