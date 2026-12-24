import "server-only";
import { jsPDF } from "jspdf";
import { A4, layoutStudentReport, type DrawCommand, type Font } from "./layout";
import { regularFont, boldFont, displayFont, reportLogo } from "./pdf-assets";
import { unicodeFont } from "./pdf-unicode";
import { printableText } from "./report-text";
import type { StudentReportData } from "./model";

const fonts: Record<Font, { file: string; family: string; style: "normal" | "bold"; data: string }> = {
  regular: { file: "GenMReportSans-Regular.ttf", family: "GenMReportSans", style: "normal", data: regularFont },
  bold: { file: "GenMReportSans-Bold.ttf", family: "GenMReportSans", style: "bold", data: boldFont },
  unicode: { file: "GenMReportUnicode-Regular.ttf", family: "GenMReportUnicode", style: "normal", data: unicodeFont },
  display: { file: "GenMReportDisplay-Regular.ttf", family: "GenMReportDisplay", style: "normal", data: displayFont },
};

function paint(pdf: jsPDF, command: DrawCommand) {
  switch (command.type) {
    case "text": {
      const font = fonts[command.font];
      pdf.setFont(font.family, font.style);
      pdf.setFontSize(command.size);
      pdf.setTextColor(command.color);
      // Explicit baseline and line positions, no renderer-dependent wrapping.
      pdf.text(printableText(command.text), command.x, command.y, { baseline: "alphabetic" });
      return;
    }
    case "rect": {
      pdf.setFillColor(command.fill);
      if (command.stroke) { pdf.setDrawColor(command.stroke); pdf.setLineWidth(0.65); }
      const style = command.stroke ? "FD" : "F";
      const radius = Math.min(command.radius ?? 0, command.width / 2, command.height / 2);
      if (radius > 0) pdf.roundedRect(command.x, command.y, command.width, command.height, radius, radius, style);
      else pdf.rect(command.x, command.y, command.width, command.height, style);
      return;
    }
    case "line":
      pdf.setDrawColor(command.color); pdf.setLineWidth(0.65);
      pdf.line(command.x, command.y, command.x + command.width, command.y);
      return;
    case "logo":
      pdf.addImage("data:image/png;base64," + reportLogo, "PNG", command.x, command.y, command.width, command.height, "genm-logo");
      return;
  }
}

/** Vector PDF renderer for the same reusable report layout on preview, print
 * and download. One PDF, no raster screenshots, no browser font differences. */
export function createStudentReportPdf(data: StudentReportData, autoPrint = false, appendedPageCount = 0) {
  const pages = layoutStudentReport(data, appendedPageCount);
  const pdf = new jsPDF({ orientation: "portrait", format: [A4.width, A4.height], unit: "pt", compress: true, putOnlyUsedFonts: true });
  for (const font of Object.values(fonts)) {
    pdf.addFileToVFS(font.file, font.data);
    pdf.addFont(font.file, font.family, font.style);
  }
  pdf.setProperties({
    title: data.mode === "demonstration" ? "Gen-M Six-Month Student Report - Demonstration" : "Gen-M Six-Month Student Report",
    author: "Gen-Mumin / The Global Awakening",
    subject: data.mode === "demonstration" ? "Fictional design demonstration only" : "Private student record",
  });
  pages.forEach((page, i) => {
    if (i > 0) pdf.addPage([A4.width, A4.height], "portrait");
    page.commands.forEach(command => paint(pdf, command));
  });
  // Real PDF bookmarks for screen navigation. They do not change the printed
  // design or introduce empty sections for missing evidence.
  const sectionLabels={academic:"Individual progress",community:"Community and personal growth",roadmap:"Learning roadmap and next term"};
  const seen=new Set<string>();
  pages.forEach((page,i)=>page.sectionStarts.forEach(section=>{
    if(!seen.has(section)){
      pdf.outline.add(null,sectionLabels[section],{pageNumber:i+1});
      seen.add(section);
    }
  }));
  if (autoPrint) pdf.autoPrint({ variant: "non-conform" });
  return pdf.output("arraybuffer");
}
