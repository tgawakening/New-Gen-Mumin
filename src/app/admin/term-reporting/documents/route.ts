import { createHash } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import { getCurrentSession } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { reportPacks } from "@/lib/student-reports/packs";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const maxLength = 8 * 1024 * 1024;
export async function POST(request: Request) {
  const session = await getCurrentSession();
  if (!session || session.user.role !== "ADMIN" || session.user.status !== "ACTIVE") return new Response("Administrator sign-in required.", {status:403});
  const origin = request.headers.get("origin");
  if (!origin || ![new URL(request.url).host,request.headers.get("host")].includes(new URL(origin).host)) return new Response("Invalid upload origin.",{status:403});
  if (Number(request.headers.get("content-length")) > maxLength+64*1024) return new Response("PDF exceeds 8 MB.",{status:413});
  const form = await request.formData();
  const campaignId = String(form.get("campaign") ?? "");
  const packKey = String(form.get("pack") ?? "");
  const done = (message: string) => new Response(null,{status:303,headers:{Location:"/admin/term-reporting?"+new URLSearchParams({tab:"student-reports",campaign:campaignId,message}),"Cache-Control":"no-store"}});
  if (!reportPacks.some(pack => pack.key === packKey) || !await db.termEvaluationCampaign.findUnique({where:{id:campaignId},select:{id:true}})) return done("Choose a valid campaign and document category.");
  const file = form.get("pdf");
  if (!(file instanceof File) || file.size === 0 || file.size > maxLength || form.get("confirmed") !== "yes") return done("Select a PDF up to 8 MB and confirm that no individual learner records are included.");
  try {
    const contents = new Uint8Array(await file.arrayBuffer());
    if (new TextDecoder().decode(contents.slice(0,5)) !== "%PDF-") return done("The document is not a PDF.");
    const pdf = await PDFDocument.load(contents);
    const pageCount = pdf.getPageCount();
    if (pageCount < 1 || pageCount > 60) return done("The document must contain 1–60 pages.");
    const data = {fileName:file.name.slice(0,180),contents,sha256:createHash("sha256").update(contents).digest("hex"),pageCount,updatedByUserId:session.user.id};
    await db.termReportDocument.upsert({where:{campaignId_packKey:{campaignId,packKey}},create:{campaignId,packKey,...data},update:data});
    return done("Department PDF stored privately for matching report drafts.");
  } catch {
    return done("Could not store the PDF. Verify that the file is readable and not encrypted.");
  }
}
