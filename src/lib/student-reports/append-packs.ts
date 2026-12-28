import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { createHash } from "node:crypto";

export async function appendReportPacks(base: Uint8Array, documents: { contents: Uint8Array; label: string }[]) {
  if (!documents.length) return base;
  const result = await PDFDocument.load(base);
  const font = await result.embedFont(StandardFonts.Helvetica);
  const sources = await Promise.all(documents.map(document=>PDFDocument.load(document.contents)));
  const total = result.getPageCount() + sources.reduce((sum,source)=>sum+source.getPageCount(),0);
  for (const source of sources) {
    for (const sourcePage of source.getPages()) {
      // Reserve an independent margin for the draft label. Preserve the
      // complete source page artwork without drawing over its content.
      const embedded = await result.embedPage(sourcePage);
      const page = result.addPage(embedded.width > embedded.height ? [841.89,595.28] : [595.28,841.89]);
      const scale = Math.min((page.getWidth()-24)/embedded.width, (page.getHeight()-48)/embedded.height);
      const width = embedded.width * scale, height = embedded.height * scale;
      page.drawPage(embedded, {x:(page.getWidth()-width)/2,y:24+(page.getHeight()-48-height)/2,width,height});
      page.drawText("GEN-M  |  ADMIN DRAFT  |  DEPARTMENTAL APPENDIX", {x:12,y:page.getHeight()-15,size:8,font,color:rgb(.3,.35,.35)});
      page.drawText("Private working draft  |  "+result.getPageCount()+" / "+total, {x:12,y:10,size:8,font,color:rgb(.3,.35,.35)});
    }
  }
  return result.save();
}

// Coordinates are measured against the exact reviewed originals, in PDF
// points from the top-left. Recompose complete visual blocks rather than
// extracting/translating text (especially Arabic glyphs and bilingual tables).
// Repeated source page headers and counters are replaced with file pagination.
type Clip = { page: number; rect: [number,number,number,number]; gap?: number; heading?: string };
type PrintLayout = { fingerprint: string; sheets: Clip[][] };
const clip = (page:number,x0:number,y0:number,x1:number,y1:number,gap=0):Clip=>({page,rect:[x0,y0,x1,y1],gap});
const body = (page:number,last:number,top=43):Clip=>clip(page,40,top,555,last);
// The reviewed Seerah report prints an HTML entity literally in three
// headings. Render the identical heading with its intended ampersand.
const repairedHeading=(page:number,top:number,bottom:number,heading:string):Clip=>({...clip(page,35,top,577,bottom),heading});
const reportRow = (page:number,top:number,bottom:number,gap=0)=>clip(page,71.5,top,540.5,bottom,gap);
const planRow = (page:number,top:number,bottom:number,gap=0)=>clip(page,31.5,top,760.5,bottom,gap);
// Small gutters keep the densely set schedule rows easy to track across
// the page. All cell text, line breaks and original emphasis stay intact.
const planRows=(page:number,bounds:number[],gap=3)=>bounds.slice(0,-1).map((top,i)=>planRow(page,top,bounds[i+1],gap));
const reportRows=(page:number,bounds:number[],gap=3)=>bounds.slice(0,-1).map((top,i)=>reportRow(page,top,bounds[i+1],gap));
const editions:Record<string,PrintLayout> = {
  "arabic-basic:report": {fingerprint:"8fc51f55572a8e1a1376489e8601308a5417667d8070cf8ee947048cd561549e",sheets:[
    [body(1,727)], [body(2,640)], [body(3,716)], [body(4,672)]
  ]},
  "arabic-basic:planner": {fingerprint:"8fc51f55572a8e1a1376489e8601308a5417667d8070cf8ee947048cd561549e",sheets:[[body(5,758)]]},
  "arabic-advanced:report": {fingerprint:"c99f505f50e3f8f43b773886e6af71064a3e4ef9b626629fe27b4c4d87189ac2",sheets:[
    [body(1,761)], [body(2,604)], [body(3,613)]
  ]},
  "arabic-advanced:planner": {fingerprint:"c99f505f50e3f8f43b773886e6af71064a3e4ef9b626629fe27b4c4d87189ac2",sheets:[[body(4,767)]]},
  "arabic-shared-report:report": {fingerprint:"a4273024fff21c93cfc9112a59d00a7a133fa8fa381facca266e882ce818c6a3",sheets:[
    [clip(1,49,50,563,741)],
    [clip(2,49,50,563,678)],
    // Bring the Arabic literacy heading and Arabic paragraph onto the same
    // sheet as its English continuation. Keep vocabulary rows unbroken.
    [clip(2,49,681,563,735),clip(3,49,50,563,633.575,12)],
    [clip(4,49,53,563,80.275),clip(3,49,633.575,563,731),clip(4,49,80.275,563,337),clip(4,49,370,563,556,18)]
  ]},
  "arabic-shared-planner:planner": {fingerprint:"8df9ab8ebe34a87065b5baf87cd7e02b7ab72b5fde513df3327c493a08c59043",sheets:[
    [clip(1,51,38,544,355),clip(1,51,375,544,444,17),clip(1,51,463,544,605,17)]
  ]},
  "seerah-report:report": {fingerprint:"3ae3761e2e2be1e3c46bad59d8f2037655e5e6d2baadd833034e5808918640f9",sheets:[
    [clip(1,35,53,577,377),repairedHeading(1,377,398,"2. COMPLETE 17-SESSION CURRICULUM & TASK LOG"),reportRow(1,402,432,8),...reportRows(1,[432,506,580,643,717])],
    [reportRow(2,54,84),...reportRows(2,[84,158,221,284,347,410,484,547,621])],
    [reportRow(3,54,84),reportRow(2,621,684,3),...reportRows(3,[84,147,221,306,380]),repairedHeading(3,390,412,"3. METHODOLOGY & PEDAGOGICAL IMPACT SUMMARY"),clip(3,35,413,577,530),repairedHeading(3,540,562,"4. FACULTY SUBMISSION & APPROVAL BLOCK"),clip(3,35,566,577,630,5)]
  ]},
  "seerah-planner:planner": {fingerprint:"79a0e0f7bba2d839a51bc095922e6679fbc76292abb9ec2e0d45e64601f4a4d3",sheets:[
    [clip(1,31,47,767,242),planRow(1,245,260.9,6),...planRows(1,[260.9,307.9,354.9,401.9,438.4,485.5])],
    [clip(2,31.5,50,760.5,66),planRow(2,69.3,84.9,7),...planRows(2,[84.9,131.9,178.9,225.9,262.4,298.9,335.4,371.9,408.4,444.9])],
    // Continue the larger table with its own repeated column header, then
    // place the existing assessment and showcase section on the same sheet.
    [planRow(3,48.3,63.9),...planRows(2,[444.9,491.9,528.4,565]),...planRows(3,[63.9,100.4,147.4,194.4,231]),clip(3,31,241,761,362,14)]
  ]},
  "life-skills:report": {fingerprint:"6b8bc024f254ed9cc679f86574c56b909c2ef17256a7c492b48340ba2f2e030a",sheets:[
    [clip(1,34,79,562,774)]
  ]},
  "life-skills:planner": {fingerprint:"6b8bc024f254ed9cc679f86574c56b909c2ef17256a7c492b48340ba2f2e030a",sheets:[
    [clip(2,34,79,562,779)],[clip(3,34,79,562,766)],[clip(4,34,79,562,755)]
  ]},
};

/** Print the verified documents using the complete original content at the
 * widest practical size. Unknown replacements retain the full source page
 * rather than applying crop coordinates from an older document. */
export async function createDepartmentPrintPdf(contents: Uint8Array, file: import("./packs").ReportPrintFile, options: {finalPrint?: boolean} = {}) {
  const source = await PDFDocument.load(contents);
  if (!Number.isInteger(file.firstPage) || !Number.isInteger(file.lastPage) || file.firstPage < 1 || file.lastPage > source.getPageCount() || file.lastPage < file.firstPage) throw new Error("Invalid document page range.");
  const result = await PDFDocument.create();
  result.setTitle("Gen-M " + file.label);
  const font = await result.embedFont(StandardFonts.Helvetica);
  const bold = await result.embedFont(StandardFonts.HelveticaBold);
  const colors = { arabic: rgb(.69,.49,.18), seerah: rgb(.13,.30,.30), "life-skills":rgb(.32,.46,.40) };
  const color = colors[file.theme];
  const edition=editions[file.key];
  const reviewed=edition && file.sha256===edition.fingerprint &&
    createHash("sha256").update(contents).digest("hex")===edition.fingerprint;
  if (reviewed) {
    const sheets=edition.sheets, landscape=file.packKey==="seerah-planner";
    const w=landscape?841.89:595.28, h=landscape?595.28:841.89;
    const side=landscape?25:32, top=51, bottom=35;
    const bodyWidth=w-2*side, available=h-top-bottom;
    const sheetSizes=sheets.map(sheet=>sheet.reduce((sum,c)=>sum+((c.rect[3]-c.rect[1])*bodyWidth/(c.rect[2]-c.rect[0]))+(c.gap??0),0));
    // One scale factor across each print file avoids typography changing on
    // every sheet; narrower table blocks retain their useful larger scale.
    const scale=Math.min(1,available/Math.max(...sheetSizes));
    for (let i=0;i<sheets.length;i++) {
      const page=result.addPage([w,h]);
      page.drawRectangle({x:0,y:h-6,width:w,height:6,color});
      page.drawText("GEN-MU'MIN  |  THE GLOBAL AWAKENING",{x:side,y:h-21,size:8.2,font:bold,color});
      page.drawText(file.label,{x:side,y:h-34,size:10,font:bold,color});
      if(file.theme==="life-skills") {
        const original=source.getPage(file.firstPage-1);
        const logo=await result.embedPage(original,{left:36,bottom:original.getHeight()-64,right:111,top:original.getHeight()-25});
        page.drawPage(logo,{x:w-side-52,y:h-35,width:52,height:27});
      }
      page.drawLine({start:{x:side,y:h-40},end:{x:w-side,y:h-40},thickness:.6,color});
      let y=top;
      for (const c of sheets[i]) {
        if(c.page<file.firstPage || c.page>file.lastPage) throw new Error("Invalid reviewed document clip.");
        const [x0,y0,x1,y1]=c.rect, original=source.getPage(c.page-1);
        const width=bodyWidth*scale,height=width*(y1-y0)/(x1-x0);
        y+=c.gap??0;
        if(c.heading){
          const x=(w-width)/2+7,baseline=h-y-height+5;
          page.drawText(c.heading,{x,y:baseline,size:11.5,font:bold,color});
          page.drawLine({start:{x,y:baseline-2},end:{x:x+Math.min(width-14,bold.widthOfTextAtSize(c.heading,11.5)),y:baseline-2},thickness:.7,color});
        }else{
          const embedded=await result.embedPage(original,{left:x0,bottom:original.getHeight()-y1,right:x1,top:original.getHeight()-y0});
          page.drawPage(embedded,{x:(w-width)/2,y:h-y-height,width,height});
        }
        y+=height;
      }
      if(y>h-bottom+.01) throw new Error("Reviewed document print content exceeds page margins.");
      page.drawLine({start:{x:side,y:27},end:{x:w-side,y:27},thickness:.5,color});
      page.drawText(options.finalPrint ? "GEN-M | DEPARTMENTAL LEARNING" : "PRIVATE FACULTY REVIEW DRAFT",{x:side,y:14,size:7.5,font,color});
      const pageLabel=(i+1)+" / "+sheets.length;
      page.drawText(pageLabel,{x:w-side-font.widthOfTextAtSize(pageLabel,8),y:14,size:8,font,color});
    }
    return result.save();
  }
  const count = file.lastPage-file.firstPage+1;
  for (let index=file.firstPage-1; index<file.lastPage; index++) {
    const embedded = await result.embedPage(source.getPage(index));
    const page = result.addPage(embedded.width>embedded.height ? [841.89,595.28] : [595.28,841.89]);
    const w=page.getWidth(),h=page.getHeight();
    // 16 pt side margins and independent header/footer, no overlap with source.
    const scale=Math.min((w-32)/embedded.width,(h-58)/embedded.height);
    const width=embedded.width*scale,height=embedded.height*scale;
    page.drawRectangle({x:0,y:h-5,width:w,height:5,color});
    page.drawText(file.label.toUpperCase(),{x:16,y:h-20,size:8,font:bold,color});
    page.drawPage(embedded,{x:(w-width)/2,y:25+(h-58-height)/2,width,height});
    page.drawLine({start:{x:16,y:22},end:{x:w-16,y:22},thickness:.5,color});
    page.drawText(options.finalPrint ? "GEN-M | DEPARTMENTAL LEARNING" : "GEN-M | PRIVATE ADMIN DRAFT",{x:16,y:10,size:7.5,font,color});
    const pageLabel=(index-file.firstPage+2)+" / "+count;
    page.drawText(pageLabel,{x:w-16-font.widthOfTextAtSize(pageLabel,8),y:10,size:8,font,color});
  }
  return result.save();
}

