import "server-only";
import { createHash } from "node:crypto";
import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import { db } from "@/lib/db";
import { loadReportWorkspace, buildStudentDraft, loadQuizCandidates } from "./live-data";
import { departmentLabels } from "./readiness";
import { requiredReportPacks, reportPrintFiles, type ReportPrintFile } from "./packs";
import { reportRevision } from "./review-version";
import { createStudentReportPdf } from "./pdf";
import { createDepartmentPrintPdf } from "./append-packs";
import { DUA_GIFT_FILENAME, isDuaGiftTerm } from "./dua-gift";
import { originalDuaGiftPdf } from "./dua-gift-pdf";
import { printReadiness, safePrintName, MAX_DISPATCH_BYTES, type ReviewerDecision } from "./print-approval";

type Workspace = NonNullable<Awaited<ReturnType<typeof loadReportWorkspace>>>;

export async function preparePrintSelection(workspace: Workspace, studentIds: string[]) {
  const learners = studentIds.map(id=>workspace.learners.find(learner=>learner.id===id && learner.coverage.length));
  if (learners.some(learner=>!learner)) return null;
  const campaignId = workspace.campaign.id;
  const [grants, teachers, reviews, candidates] = await Promise.all([
    db.termReportReviewer.findMany({where:{campaignId,enabled:true},select:{teacherUserId:true}}),
    db.teacherProfile.findMany({where:{isActive:true,user:{role:"TEACHER",status:"ACTIVE"}},select:{userId:true}}),
    db.termReportFacultyReview.findMany({where:{campaignId,studentId:{in:studentIds}},orderBy:{updatedAt:"desc"},select:{studentId:true,teacherUserId:true,decision:true,revision:true}}),
    workspace.quizKeys.length ? loadQuizCandidates(workspace) : Promise.resolve([]),
  ]);
  const active = grants.filter(grant=>teachers.some(teacher=>teacher.userId===grant.teacherUserId)).map(grant=>grant.teacherUserId).sort();
  const prepare = async (learner: Workspace["learners"][number])=>{
    const draft=await buildStudentDraft(workspace,learner.id,[],undefined,candidates);
    if (!draft) return null;
    const files=reportPrintFiles(draft,workspace.documents), revision=reportRevision(draft,files);
    const reviewers: ReviewerDecision[]=active.map(userId=>{
      const current=reviews.find(review=>review.studentId===learner.id && review.teacherUserId===userId && review.revision===revision);
      const latest=reviews.find(review=>review.studentId===learner.id && review.teacherUserId===userId);
      // A previous requested change remains visible but is not an approval.
      // Once a report changes, the old review cannot approve its new contents.
      return {userId,decision:current?.decision??null,revision:current?.revision??latest?.revision};
    });
    const readiness=printReadiness({
      draft,files,requiredPacks:requiredReportPacks(draft),revision,reviewers,complete:learner.complete,
      coverageConflicts:learner.coverage.filter(c=>c.conflict).map(c=>departmentLabels[c.department]),
    });
    return {id:learner.id,name:learner.name,draft,files,revision,...readiness};
  };
  const items: NonNullable<Awaited<ReturnType<typeof prepare>>>[]=[];
  // Sequential report groups avoid a request flooding the database pool.
  for(let i=0;i<learners.length;i+=2){
    const group=await Promise.all(learners.slice(i,i+2).map(learner=>prepare(learner!)));
    for(const item of group){if(!item)return null;items.push(item);}
  }
  return items;
}

type PreparedItem = NonNullable<Awaited<ReturnType<typeof preparePrintSelection>>>[number];

export async function validateDispatchPdf(file: File): Promise<Uint8Array> {
  if(file.size<5 || file.size>MAX_DISPATCH_BYTES)throw new Error("Invalid dispatch PDF size.");
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(Buffer.from(bytes.subarray(0,5)).toString("ascii")!=="%PDF-")throw new Error("The dispatch list must be a PDF.");
  const pdf=await PDFDocument.load(bytes);
  if(pdf.getPageCount()<1 || pdf.getPageCount()>10)throw new Error("Invalid dispatch PDF page count.");
  return bytes;
}

const MAX_ARCHIVE_BYTES=80*1024*1024;
function departmentFilename(file: ReportPrintFile, index: number) {
  const label=file.key.replace(/:/g,"-");
  return String(index+2).padStart(2,"0")+"_"+safePrintName(label)+".pdf";
}

/** The same private data and class-specific renderer as the reviewed draft.
 * This entry point is called only after server-side authorization and approval.
 * Nothing is published, copied to public storage or written back to records. */
export async function createPakistanPrintZip(workspace: Workspace, items: PreparedItem[], dispatch?:Uint8Array) {
  if (!items.length || items.some(item=>item.blockers.length)) throw new Error("Print selection not ready.");
  const zip=new JSZip();
  const rendered=new Map<string,Uint8Array>();
  let totalBytes=0;
  const add=(path:string,contents:Uint8Array)=>{
    totalBytes+=contents.byteLength;
    if(totalBytes>MAX_ARCHIVE_BYTES)throw new Error("Print pack exceeds size limit.");
    zip.file(path,contents);
  };
  const departmentPdf=async(file:ReportPrintFile)=>{
    const cacheKey=file.key+":"+file.sha256;
    const cached=rendered.get(cacheKey);
    if(cached)return cached;
    const stored=await db.termReportDocument.findUnique({where:{campaignId_packKey:{campaignId:workspace.campaign.id,packKey:file.packKey}},select:{sha256:true,contents:true}});
    if(!stored || stored.sha256!==file.sha256 || createHash("sha256").update(stored.contents).digest("hex")!==file.sha256)throw new Error("Departmental source changed.");
    const pdf=await createDepartmentPrintPdf(stored.contents,file,{finalPrint:true});
    rendered.set(cacheKey,pdf);
    return pdf;
  };
  const instructionLines=[
    "GEN-M | Pakistan print pack",workspace.campaign.term.title,
    items.length+" individual student packs. Print on A4 using the orientation of each PDF.",
    "Main individual reports: full colour, good-quality matte paper.",
    "Departmental reports and planners: separate booklets on standard A4 paper.",
    "Print one complete sample pack and obtain approval before printing the remaining copies.",
    "Keep each student's files together. Do not interchange student-specific reports.",
    "Private student information: share only with authorised printing and delivery staff.",
    "", "Student folders:",
  ];
  for(const [index,item] of items.entries()){
    const folder=String(index+1).padStart(2,"0")+"_"+safePrintName(item.name);
    const individual="01_Individual_Report.pdf";
    add(folder+"/"+individual,new Uint8Array(createStudentReportPdf({...item.draft,draft:false,draftWarnings:undefined})));
    instructionLines.push(folder+" ("+(item.files.length+1)+" report PDFs)");
    for(const [fileIndex,file] of item.files.entries()){
      add(folder+"/"+departmentFilename(file,fileIndex),await departmentPdf(file));
    }
  }
  if(isDuaGiftTerm(workspace.campaign.term)){
    add("Shared/"+DUA_GIFT_FILENAME,new Uint8Array(originalDuaGiftPdf()));
    instructionLines.push("", "Shared dua: print "+items.length+" copies of the original two-page PDF on portrait A4, double-sided, flip on long edge. Use thick matte card if agreed. Include one sheet per learner.");
  }
  if(dispatch){
    add("Dispatch/Gen-M_Pakistan_Dispatch_List.pdf",dispatch);
    instructionLines.push("", "Use the separate dispatch list to match student packs and courier parcels. Do not include the list in any family parcel.");
  }else instructionLines.push("", "Courier addresses are not included. Use the separately supplied private dispatch list.");
  zip.file("00_Print_Instructions.txt",instructionLines.join("\r\n")+"\r\n");
  return zip.generateAsync({type:"nodebuffer",compression:"STORE"});
}
