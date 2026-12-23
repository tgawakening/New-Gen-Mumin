import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

export async function appendReportPacks(base: Uint8Array, documents: { contents: Uint8Array; label: string }[]) {
  if (!documents.length) return base;
  const result = await PDFDocument.load(base);
  const font = await result.embedFont(StandardFonts.Helvetica);
  for (const document of documents) {
    const source = await PDFDocument.load(document.contents);
    for (const sourcePage of source.getPages()) {
      // Reserve an independent margin for the draft label. Preserve the
      // complete source page artwork without drawing over its content.
      const embedded = await result.embedPage(sourcePage);
      const page = result.addPage([595.28, 841.89]);
      const scale = Math.min((page.getWidth()-24)/embedded.width, (page.getHeight()-48)/embedded.height);
      const width = embedded.width * scale, height = embedded.height * scale;
      page.drawPage(embedded, {x:(page.getWidth()-width)/2,y:24+(page.getHeight()-48-height)/2,width,height});
      page.drawText("GEN-M  |  ADMIN DRAFT  |  DEPARTMENTAL APPENDIX", {x:12,y:page.getHeight()-15,size:8,font,color:rgb(.3,.35,.35)});
      page.drawText("Private working draft  |  Appendix page "+result.getPageCount(), {x:12,y:10,size:8,font,color:rgb(.3,.35,.35)});
    }
  }
  return result.save();
}
