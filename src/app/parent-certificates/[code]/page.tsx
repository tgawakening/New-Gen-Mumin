import { parentCertificateStyle } from "@/lib/community/parent-certificate-style";
import { recognitionDate } from "@/lib/community/recognition-date";
import { canAwardWeeklyCertificates, weeklyCertificateSignatory } from "@/lib/teacher/recognition-permissions";
import { RecognitionCertificate } from "@/components/dashboard/RecognitionCertificate";
import { recognitionWeekLabel } from "@/lib/community/recognition-week";
import { notFound, redirect } from "next/navigation";
import { CertificateActions } from "@/components/dashboard/CertificateActions";
import { getCurrentSession } from "@/lib/auth/session";
import { db } from "@/lib/db";
type Props={params:Promise<{code:string}>};
export default async function ParentCertificatePage({params}:Props){const session=await getCurrentSession();if(!session)redirect("/auth/login");const {code}=await params;const award=await db.parentRecognitionAward.findUnique({where:{certificateCode:code},include:{parent:{include:{user:true}}}});if(!award||(!award.isPublic&&session.user.role!=="ADMIN"&&!canAwardWeeklyCertificates(session.user))||award.revokedAt)notFound();if(!["ADMIN","TEACHER"].includes(session.user.role)&&!canAwardWeeklyCertificates(session.user)&&award.parent.userId!==session.user.id)notFound();const teacher=await db.user.findUnique({where:{id:award.awardedByUserId},select: { firstName: true, lastName: true, email: true }});const name=award.recipientName||`${award.parent.user.firstName} ${award.parent.user.lastName??""}`.trim();const teacherName=weeklyCertificateSignatory(teacher);const artwork=parentCertificateStyle(award.badgeKey);return <main className="min-h-screen bg-[#f0ecee] px-3 py-6 sm:p-8 print:bg-white print:p-0"><div className="overflow-x-auto" data-certificate-preview><RecognitionCertificate kind={artwork.kind} name={name} title={artwork.title} recognition={award.title} evidence={award.evidence} week={award.featuredWeek ? recognitionWeekLabel(award.featuredWeek) : undefined} date={new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "Asia/Karachi" }).format(recognitionDate(award))} teacher={teacherName} code={award.certificateCode} /></div><CertificateActions filename={name + " " + artwork.title}/></main>;
}
