import "server-only";
import { createHash } from "node:crypto";
import JSZip from "jszip";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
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

export type PreparedItem = NonNullable<Awaited<ReturnType<typeof preparePrintSelection>>>[number];

export async function validateDispatchPdf(file: File): Promise<Uint8Array> {
  if(file.size<5 || file.size>MAX_DISPATCH_BYTES)throw new Error("Invalid dispatch PDF size.");
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(Buffer.from(bytes.subarray(0,5)).toString("ascii")!=="%PDF-")throw new Error("The dispatch list must be a PDF.");
  const pdf=await PDFDocument.load(bytes);
  if(pdf.getPageCount()<1 || pdf.getPageCount()>10)throw new Error("Invalid dispatch PDF page count.");
  return bytes;
}

const MAX_ARCHIVE_BYTES=80*1024*1024;
const BOOKLET_FILENAME="02_Combined_Departmental_Booklet.pdf";
type BookletSection={label:string;firstPage:number;lastPage:number};
type DepartmentBooklet={bytes:Uint8Array;pageCount:number;sections:BookletSection[]};

/** Copy finished, approved pages rather than reflowing their text or
 * flattening them to images. Mixed portrait/landscape A4 pages retain their
 * original media boxes, rotation and readable section headers. No separator
 * sheets, additional covers, or intentionally blank pages are inserted. */
async function compileDepartmentBooklet(files:ReportPrintFile[],render:(file:ReportPrintFile)=>Promise<Uint8Array>):Promise<DepartmentBooklet>{
  if(!files.length)throw new Error("No departmental pages to compile.");
  const document=await PDFDocument.create();
  document.setTitle("Gen-M | Departmental Learning & Next-Term Curriculum");
  const sections:BookletSection[]=[];
  // reportPrintFiles supplies the approved Arabic, Seerah, Life Skills order,
  // with each department's learning report followed by its next-term planner.
  // Do not independently sort, deduplicate pages, or guess at planner splits.
  for(const file of files){
    const source=await PDFDocument.load(await render(file));
    if(!source.getPageCount())throw new Error("Empty departmental document.");
    const firstPage=document.getPageCount()+1;
    const pages=await document.copyPages(source,source.getPageIndices());
    for(const page of pages)document.addPage(page);
    sections.push({label:file.label,firstPage,lastPage:document.getPageCount()});
  }
  const pageCount=document.getPageCount();
  return {bytes:await document.save(),pageCount,sections};
}

/** The exact source verification used by both the final ZIP and private
 * design preview. Never accept a document key or bytes supplied by a client. */
async function renderDepartmentPrintFile(campaignId:string,file:ReportPrintFile){
  const stored=await db.termReportDocument.findUnique({where:{campaignId_packKey:{campaignId,packKey:file.packKey}},select:{sha256:true,contents:true}});
  if(!stored || stored.sha256!==file.sha256 || createHash("sha256").update(stored.contents).digest("hex")!==file.sha256)throw new Error("Departmental source changed.");
  return createDepartmentPrintPdf(stored.contents,file,{finalPrint:true});
}
function renderIndividualPrintFile(item:PreparedItem){
  return new Uint8Array(createStudentReportPdf({...item.draft,draft:false,draftWarnings:undefined}));
}

export type ReportGalleryView="full"|"individual"|"booklet"|"dua";
export function isReportGalleryView(value:unknown):value is ReportGalleryView{
  return value==="full" || value==="individual" || value==="booklet" || value==="dua";
}

/** Reuse the exact print renderers, then mark the academic preview only.
 * Copy pages without resizing; the whole-pack view is for screen review, not
 * an alternative to the approved two-file printing ZIP. */
export async function createReportGalleryPreview(workspace:Workspace,item:PreparedItem,view:ReportGalleryView){
  const gift=isDuaGiftTerm(workspace.campaign.term);
  if(view==="dua"){
    if(!gift)throw new Error("Dua unavailable for this term.");
    return new Uint8Array(originalDuaGiftPdf());
  }
  if(view==="booklet"&&!item.files.length)throw new Error("No departmental booklet.");
  const document=await PDFDocument.create();
  document.setTitle("Gen-M | Private report design preview");
  const append=async(bytes:Uint8Array)=>{
    const source=await PDFDocument.load(bytes);
    if(!source.getPageCount())throw new Error("Empty preview document.");
    const pages=await document.copyPages(source,source.getPageIndices());
    for(const page of pages)document.addPage(page);
  };
  if(view==="full"||view==="individual")await append(renderIndividualPrintFile(item));
  if((view==="full"||view==="booklet")&&item.files.length){
    const booklet=await compileDepartmentBooklet(item.files,file=>renderDepartmentPrintFile(workspace.campaign.id,file));
    await append(booklet.bytes);
  }
  // Render the actual final design without altering its content or pagination.
  // A small label is added inside the unused bottom margin on every academic
  // page. The original shared dua has no personal student data.
  const font=await document.embedFont(StandardFonts.HelveticaBold);
  const text="PRIVATE ADMIN PREVIEW - NOT FOR DISTRIBUTION",size=6;
  for(const page of document.getPages()){
    page.drawText(text,{x:(page.getWidth()-font.widthOfTextAtSize(text,size))/2,y:3,size,font,color:rgb(.36,.39,.39)});
  }
  if(view==="full"&&gift)await append(new Uint8Array(originalDuaGiftPdf()));
  return document.save();
}

/** The same private data and class-specific renderer as the reviewed draft.
 * This entry point is called only after server-side authorization and approval.
 * Nothing is published, copied to public storage or written back to records. */
export async function createPakistanPrintZip(workspace: Workspace, items: PreparedItem[], dispatch?:Uint8Array) {
  if (!items.length || items.some(item=>item.blockers.length)) throw new Error("Print selection not ready.");
  const zip=new JSZip();
  const rendered=new Map<string,Uint8Array>();
  const booklets=new Map<string,DepartmentBooklet>();
  let totalBytes=0;
  const add=(path:string,contents:Uint8Array)=>{
    totalBytes+=contents.byteLength;
    if(totalBytes>MAX_ARCHIVE_BYTES)throw new Error("Print pack exceeds size limit.");
    zip.file(path,contents);
  };
  const departmentPdf=async(file:ReportPrintFile)=>{
    const cacheKey=JSON.stringify(file);
    const cached=rendered.get(cacheKey);
    if(cached)return cached;
    const pdf=await renderDepartmentPrintFile(workspace.campaign.id,file);
    rendered.set(cacheKey,pdf);
    return pdf;
  };
  const instructionLines=[
    "GEN-M | Pakistan print pack",workspace.campaign.term.title,
    items.length+" individual student packs.",
    "",
    "PRINTING AND ASSEMBLY",
    "IMPORTANT: print the original PDF files directly in Adobe Acrobat Reader or a browser PDF viewer. Do not open, convert or resave them in Microsoft Word; Word reconstructs the layout and may move headings, icons or text.",
    "Use A4 paper and normal PDF printing (not booklet imposition or multiple pages per sheet). For a taller individual PDF, select Fit to printable area on A4, or use matching longer paper at actual size. For standard A4 PDFs, use actual size / 100% only if nothing clips. Disable extra browser headers and footers.",
    "01 Individual report card: full colour on matte A4 paper (120-160 GSM recommended), double-sided, flip on the long edge. Every main report has exactly two matching pages, one duplex sheet. Taller pages preserve longer feedback, rather than adding a third page. Check the PDF dimensions listed for each student and approve a printed sample for readability.",
    "02 Combined departmental booklet: standard A4 paper (80-100 GSM recommended), double-sided to reduce paper usage. Keep one booklet per learner, in the PDF page order.",
    "The booklet preserves the source portrait and landscape layouts. Use A4 with auto orientation/centre and fit to printable area without cropping; verify duplex flip direction on the sample, especially where orientation changes.",
    "Use simple stapling or suitable binding for the booklet. Do not add cover sheets, blank pages or separate departmental bindings. Obtain approval for any grayscale printing.",
    "Print one complete sample pack and obtain approval before printing the remaining copies. Request a quote by printed side, paper, binding and courier.",
    "Keep the individual report and matching departmental booklet together, with one shared dua sheet per learner. Group sibling packs into one parcel only when the dispatch list specifies the same household.",
    "Private student information: share only with authorised printing and delivery staff.",
    "", "STUDENT FOLDERS AND EXACT PDF PAGE COUNTS",
  ];
  let mainPages=0,minimumMainSheets=0,departmentPages=0,minimumDepartmentSheets=0,bookletCount=0;
  for(const [index,item] of items.entries()){
    const folder=String(index+1).padStart(2,"0")+"_"+safePrintName(item.name);
    const individual=renderIndividualPrintFile(item);
    const individualDocument=await PDFDocument.load(individual);
    const individualPages=individualDocument.getPageCount();
    const size=individualDocument.getPage(0).getSize();
    if(individualPages!==2||individualDocument.getPages().some(page=>Math.abs(page.getWidth()-size.width)>.5||Math.abs(page.getHeight()-size.height)>.5))throw new Error("Individual report must have exactly two matching pages.");
    const paperHeight=Math.round(size.height*25.4/72);
    add(folder+"/01_Individual_Report.pdf",individual);
    mainPages+=individualPages;
    minimumMainSheets+=Math.ceil(individualPages/2);
    instructionLines.push("",folder,"  Individual report: "+individualPages+" pages (one duplex sheet), PDF size "+Math.round(size.width*25.4/72)+" × "+paperHeight+" mm"+(paperHeight>297?" - Fit to printable area on A4 or use matching longer paper":""));
    if(item.files.length){
      // Identical enrolled class packs may be reused within this request, but
      // the ZIP still includes a separate copy inside each student's folder.
      const key=JSON.stringify(item.files);
      let booklet=booklets.get(key);
      if(!booklet){
        booklet=await compileDepartmentBooklet(item.files,departmentPdf);
        booklets.set(key,booklet);
      }
      add(folder+"/"+BOOKLET_FILENAME,booklet.bytes);
      bookletCount++;
      departmentPages+=booklet.pageCount;
      minimumDepartmentSheets+=Math.ceil(booklet.pageCount/2);
      instructionLines.push("  Combined departmental booklet: "+booklet.pageCount+" pages (minimum "+Math.ceil(booklet.pageCount/2)+" duplex sheets)");
      for(const section of booklet.sections){
        const range=section.firstPage===section.lastPage?String(section.firstPage):section.firstPage+"-"+section.lastPage;
        instructionLines.push("    Booklet page "+range+": "+section.label);
      }
    }else instructionLines.push("  No departmental booklet in this pack.");
  }
  instructionLines.push("", "PRINT QUOTE TOTALS",
    items.length+" individual report PDFs: "+mainPages+" printed sides, "+minimumMainSheets+" duplex matte sheets (A4 fit or matching PDF paper size).",
    bookletCount+" combined departmental booklets: "+departmentPages+" printed sides.",
    "Minimum standard-paper sheets for duplex booklets: "+minimumDepartmentSheets+". Actual sheet usage depends on printer duplex settings and orientation changes; check the sample. Main reports and dua are separate paper types."
  );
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

