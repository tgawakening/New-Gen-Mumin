import Link from "next/link";
import { redirect } from "next/navigation";
import { TeacherDashboardFrame } from "@/components/dashboard/teacher/TeacherDashboardFrame";
import { TermEvaluationWorkspace } from "@/components/dashboard/teacher/TermEvaluationWorkspace";
import { getCurrentSession, getDashboardHome } from "@/lib/auth/session";
import { getTeacherNavItems } from "@/lib/teacher/nav";
import { teacherEvaluationData } from "@/lib/term-evaluations/service";
import { teacherEvaluationPath } from "@/lib/term-evaluations/questionnaire";

export default async function TermEvaluationsPage({ searchParams }: { searchParams: Promise<{ campaign?: string }> }) {
  const session = await getCurrentSession();
  const { campaign: requestedCampaign } = await searchParams;
  if (!session) {
    const next = requestedCampaign && /^[a-zA-Z0-9_-]{1,128}$/.test(requestedCampaign)
      ? teacherEvaluationPath + "?campaign=" + requestedCampaign : teacherEvaluationPath;
    redirect("/auth/login?next=" + encodeURIComponent(next));
  }
  if (session.user.role !== "TEACHER") redirect(getDashboardHome(session.user.role));
  const { campaigns, campaign, rows } = await teacherEvaluationData(session.user.id, requestedCampaign);
  return <TeacherDashboardFrame title="Term-End Evaluations" subtitle="Complete a private assessment for each learner on your teaching roster." navItems={getTeacherNavItems()}>
    {campaigns.length > 1 && <nav aria-label="Evaluation terms" className="flex flex-wrap gap-2">
      {campaigns.map(item => <Link key={item.id} aria-current={item.id === campaign?.id ? "page" : undefined} className="rounded-full border bg-white px-4 py-2 text-sm font-semibold" href={teacherEvaluationPath + "?campaign=" + encodeURIComponent(item.id)}>{item.term.title}</Link>)}
    </nav>}
    {campaign ? <TermEvaluationWorkspace key={campaign.id} campaignId={campaign.id} term={campaign.term.title}
      deadline={campaign.deadline.toISOString()} initialRows={rows} /> : <p className="rounded-2xl bg-white p-5">No evaluation campaign has been published yet.</p>}
  </TeacherDashboardFrame>;
}
