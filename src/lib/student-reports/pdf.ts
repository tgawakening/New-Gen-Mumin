import "server-only";
import { jsPDF } from "jspdf";
import { A4, auditReportLayout, layoutStudentReport, type DrawCommand, type Font } from "./layout";
import { regularFont, boldFont, displayFont, reportLogo } from "./pdf-assets";
import { reportAvatars } from "./report-avatars";
import { unicodeFont } from "./pdf-unicode";
import { printableText } from "./report-text";
import type { StudentReportData } from "./model";

const fonts: Record<Font, { file: string; family: string; style: "normal" | "bold"; data: string }> = {
  regular: { file: "GenMReportSans-Regular.ttf", family: "GenMReportSans", style: "normal", data: regularFont },
  bold: { file: "GenMReportSans-Bold.ttf", family: "GenMReportSans", style: "bold", data: boldFont },
  unicode: { file: "GenMReportUnicode-Regular.ttf", family: "GenMReportUnicode", style: "normal", data: unicodeFont },
  display: { file: "GenMReportDisplay-Regular.ttf", family: "GenMReportDisplay", style: "normal", data: displayFont },
};

// Small, monochrome vector symbols. The surrounding text always supplies the
// meaning, even when a report is printed in greyscale.
function paintIcon(pdf: jsPDF,c: Extract<DrawCommand,{type:"icon"}>) {
  const k=c.width/24;
  const line=(...points:number[])=>{
    for(let i=2;i<points.length;i+=2)pdf.line(c.x+points[i-2]*k,c.y+points[i-1]*k,c.x+points[i]*k,c.y+points[i+1]*k);
  };
  const circle=(x:number,y:number,r:number)=>pdf.circle(c.x+x*k,c.y+y*k,r*k,"S");
  const rect=(x:number,y:number,w:number,h:number)=>pdf.roundedRect(c.x+x*k,c.y+y*k,w*k,h*k,1.5*k,1.5*k,"S");
  pdf.setDrawColor(c.color);pdf.setLineWidth(Math.max(.65,k*1.7));
  switch(c.name){
    case "book":line(12,6,8,3,2,4,2,20,8,19,12,22,16,19,22,20,22,4,16,3,12,6,12,22);break;
    case "history":circle(12,12,9);line(12,6,12,12,16,14);line(3,3,3,8,8,8);break;
    case "compass":circle(12,12,10);line(16,7,14,14,7,17,10,10,16,7);break;
    case "chart":line(3,3,3,21,22,21);line(7,17,7,12);line(12,17,12,8);line(17,17,17,5);break;
    case "review":rect(3,3,18,15);line(7,18,7,22,12,18);line(7,8,17,8);line(7,13,15,13);break;
    case "people":circle(12,6,3);circle(4.5,9,2.5);circle(19.5,9,2.5);line(6,21,6,16,9,13,15,13,18,16,18,21);line(1,19,1,15,4,13);line(23,19,23,15,20,13);break;
    case "award":circle(12,9,6);line(8,14,6,22,12,19,18,22,16,14);break;
    case "calendar":rect(3,5,18,16);line(3,10,21,10);line(8,2,8,7);line(16,2,16,7);line(7,15,10,18,16,13);break;
    case "sun":circle(12,12,5);for(let i=0;i<8;i++){const a=i*Math.PI/4;line(12+Math.cos(a)*8,12+Math.sin(a)*8,12+Math.cos(a)*11,12+Math.sin(a)*11);}break;
    case "clock":circle(12,12,10);line(12,5,12,12,17,15);break;
    case "checklist":rect(4,2,16,20);line(7,8,9,10,13,6);line(14,9,17,9);line(7,15,9,17,13,13);line(14,16,17,16);break;
    case "person":circle(12,6,4);line(4,22,4,17,8,13,16,13,20,17,20,22);break;
    case "heart":line(12,21,3,12,2,8,4,4,8,3,12,7,16,3,20,4,22,8,21,12,12,21);break;
    case "growth":line(4,21,4,3);line(4,21,22,21);line(7,16,12,11,15,14,21,6);line(16,6,21,6,21,11);break;
    case "info":circle(12,12,10);line(12,10,12,17);circle(12,6.5,.6);break;
    case "route":circle(4,5,2);circle(20,19,2);line(6,5,18,5,18,12,6,12,6,19,18,19);break;
  }
}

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
    case "icon":
      paintIcon(pdf,command);
      return;
    case "avatar":
      pdf.addImage("data:image/png;base64," + reportAvatars[command.kind], "PNG", command.x, command.y, command.width, command.height, "genm-avatar-"+command.kind);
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
  const issues = auditReportLayout(pages);
  if (issues.length) throw new Error("Report layout preflight failed: "+issues.map(issue=>"page "+issue.page+" "+issue.kind).join("; "));
  const pdf = new jsPDF({ orientation: "portrait", format: [A4.width, pages[0].height??A4.height], unit: "pt", compress: true, putOnlyUsedFonts: true });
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
    if (i > 0) pdf.addPage([A4.width, page.height??A4.height], "portrait");
    page.commands.forEach(command => paint(pdf, command));
  });
  // Real PDF bookmarks for screen navigation. They do not change the printed
  // design or introduce empty sections for missing evidence.
  const sectionLabels={academic:"Individual progress",community:"Community and personal growth",roadmap:"Community Building roadmap",feedback:"Teacher feedback and next steps"};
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
