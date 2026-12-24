import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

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

/** Independent print-ready class document. Only the verified range specified
 * by the scoped print manifest is used. Original artwork is preserved at a
 * uniform scale and each file has its own A4 pagination. */
export async function createDepartmentPrintPdf(contents: Uint8Array, file: import("./packs").ReportPrintFile) {
  const source = await PDFDocument.load(contents);
  if (!Number.isInteger(file.firstPage) || !Number.isInteger(file.lastPage) || file.firstPage < 1 || file.lastPage > source.getPageCount() || file.lastPage < file.firstPage) throw new Error("Invalid document page range.");
  const result = await PDFDocument.create();
  result.setTitle("Gen-M " + file.label);
  const font = await result.embedFont(StandardFonts.Helvetica);
  const bold = await result.embedFont(StandardFonts.HelveticaBold);
  const colors = { arabic: rgb(.69,.49,.18), seerah: rgb(.13,.30,.30), "life-skills":rgb(.32,.46,.40) };
  const color = colors[file.theme];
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
    page.drawText("GEN-M | PRIVATE ADMIN DRAFT",{x:16,y:10,size:7.5,font,color});
    const pageLabel=(index-file.firstPage+2)+" / "+count;
    page.drawText(pageLabel,{x:w-16-font.widthOfTextAtSize(pageLabel,8),y:10,size:8,font,color});
  }
  return result.save();
}
