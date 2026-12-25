import { fontFor, printableText, textMetrics, type ReportFont } from "./report-text";
import { recordedRatio, supportedHomeworkPercentage, validPercentage, type DepartmentAssessment, type StudentReportData, type TeacherEvaluation, type Recognition, type PrayerRecord } from "./model";

export const A4 = { width: 595.276, height: 841.89 };
const M = 35, W = A4.width - M * 2, RIGHT = M + W, BOTTOM = 785;
// Hard minimums for every live report, independent of the density variant.
const SECTION_GAP = 28, SECTION_HEADING_BOTTOM = 23, SUBSECTION_GAP = 14;
export const palette = {
  ink: "#223840", muted: "#62747a", teal: "#214b4b", white: "#ffffff",
  cream: "#fff9e8", offWhite: "#f7f7f2", paleTeal: "#eaf1ed", border: "#dce2dd",
  yellow: "#f5d878", gold: "#bb8d2a", track: "#e9e6d8",
  contribution: ["#b18434", "#37645f", "#88aca5", "#d7b56c", "#6b8675", "#536d7d", "#94886d", "#3e827d"],
};
export type Font = ReportFont;
export type ReportIcon = "book" | "history" | "compass" | "chart" | "review" | "people" | "award" | "calendar" | "sun" | "clock" | "checklist" | "route";
export type DrawCommand =
  | { type: "text"; x: number; y: number; text: string; size: number; font: Font; color: string }
  | { type: "rect"; x: number; y: number; width: number; height: number; fill: string; stroke?: string; radius?: number }
  | { type: "line"; x: number; y: number; width: number; color: string }
  | { type: "logo"; x: number; y: number; width: number; height: number }
  | { type: "icon"; name: ReportIcon; x: number; y: number; width: number; height: number; color: string };
export type ReportSection = "academic" | "community" | "roadmap";
export type ReportPage = { section: ReportSection; sectionStarts: ReportSection[]; commands: DrawCommand[] };
type Block = { height: number; commands: DrawCommand[] };

const fmt = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 });
const number = (value?: number) => value !== undefined && Number.isFinite(value) ? fmt.format(value) : "Not recorded";
const percent = (value: number) => fmt.format(value) + "%";
const present = (value?: string) => value?.trim() || "Not recorded";
const departmentStyles:Record<string,{accent:string;background:string}> = {
  arabic: { accent: "#a1782d", background: "#fcf7eb" },
  seerah: { accent: "#285653", background: "#eff6f4" },
  "life-skills": { accent: "#537564", background: "#f0f5ef" },
};
const departmentIcon=(department:string):ReportIcon=>department==="arabic"?"book":department==="seerah"?"history":department==="life-skills"?"compass":"review";
const subsectionIcon=(title:string):ReportIcon=>title.startsWith("Academic")?"chart":title.startsWith("Teacher")?"review":title.includes("homework")?"checklist":title.includes("tracker")?"calendar":title.includes("Recognition")?"award":title.includes("Contribution")?"chart":title.includes("Community")?"people":"route";
const departmentStyle=(department:string)=>departmentStyles[department] ?? { accent: palette.teal, background: palette.offWhite };

export function measureText(text: string, size: number, font: Font = "regular") {
  const metrics = textMetrics(fontFor(text,font));
  return Array.from(printableText(text)).reduce((sum, character) => sum + (metrics.widths[character.codePointAt(0)!] ?? metrics.units), 0) * size / metrics.units * (/[\u0600-\u06ff\ufb50-\ufdff\ufe70-\ufeff]/u.test(text) ? 1.12 : 1);
}

/** The report uses explicit lines; both layout and PDF use the same embedded fonts.
 * Break an unusually long word instead of clipping, and retain explicit paragraphs. */
export function wrapText(value: string, width: number, size = 8.6, font: Font = "regular"): string[] {
  const lines: string[] = [];
  for (const paragraph of value.replace(/\r\n?/g, "\n").split("\n")) {
    const tokens = paragraph.trim().split(/\s+/u).filter(Boolean);
    if (!tokens.length) { lines.push(""); continue; }
    let line = "";
    for (const token of tokens) {
      const candidate = line ? line + " " + token : token;
      if (measureText(candidate, size, font) <= width) { line = candidate; continue; }
      if (line) { lines.push(line); line = ""; }
      if (measureText(token, size, font) <= width) { line = token; continue; }
      for (const char of Array.from(token)) {
        if (line && measureText(line + char, size, font) > width) { lines.push(line); line = ""; }
        line += char;
      }
    }
    if (line) lines.push(line);
  }
  return lines.length ? lines : [""];
}

class Paint {
  commands: DrawCommand[] = [];
  text(text: string, x: number, y: number, size = 8.6, font: Font = "regular", color: string = palette.ink, align: "left" | "right" | "center" = "left") {
    if (!text) return;
    const dx = align === "right" ? measureText(text, size, font) : align === "center" ? measureText(text, size, font) / 2 : 0;
    this.commands.push({ type: "text", x: x - dx, y, text, size, font: fontFor(text,font), color });
  }
  lines(lines: string[], x: number, y: number, size = 8.6, font: Font = "regular", color: string = palette.ink, leading = size * 1.36) {
    lines.forEach((line, index) => this.text(line, x, y + index * leading, size, font, color));
  }
  rect(x: number, y: number, width: number, height: number, fill: string, stroke?: string, radius = 0) {
    this.commands.push({ type: "rect", x, y, width, height, fill, stroke, radius });
  }
  line(x: number, y: number, width: number, color = palette.border) { this.commands.push({ type: "line", x, y, width, color }); }
  icon(name: ReportIcon, x: number, y: number, size: number, color = palette.teal) { this.commands.push({ type: "icon", name, x, y, width: size, height: size, color }); }
  logo() { this.commands.push({ type: "logo", x: M, y: 22.57, width: 77, height: 43.43 }); }
  block(height: number): Block { return { height, commands: this.commands }; }
}

const headings = {
  academic: { kicker: "INDIVIDUAL PROGRESS", title: "Six-Month Student Report", subtitle: "Academic progress, character development and practical learning" },
  community: { kicker: "CHARACTER & COMMUNITY", title: "Growth beyond the classroom", subtitle: "Recorded contributions, recognition and private habit-tracking. No worship or character grade." },
  roadmap: { kicker: "DEPARTMENTAL ROADMAP", title: "Learning journey & next term", subtitle: "Class learning and the next steps for the academic journey." },
};

class PageFlow {
  pages: ReportPage[] = [];
  y = 160;
  section: ReportPage["section"] = "academic";
  readonly data: StudentReportData;
  constructor(data: StudentReportData, public comfortable = false) { this.data = data; }

  start(section: ReportPage["section"], continued = false) {
    this.section = section;
    const p = new Paint(), h = headings[section];
    p.rect(0, 0, A4.width, 7, this.data.mode === "student" ? ({ academic: palette.yellow, community: "#81a59a", roadmap: palette.teal })[section] : palette.yellow);
    p.logo();
    p.text("GEN-MU'MIN FAMILY", 122, 35, 11, "bold");
    p.text("THE GLOBAL AWAKENING", 122, 47.5, 7.5, "regular", palette.muted);
    // Term headers are usually short; wrap inside their allocated right column.
    let headerSize = 9;
    let header = wrapText(this.data.term.header, 200, headerSize, "bold");
    while (header.length > 2 && headerSize > 6) { headerSize -= 0.5; header = wrapText(this.data.term.header, 200, headerSize, "bold"); }
    if (header.length > 2) header = ["ACADEMIC TERM"];
    header.forEach((line, i) => p.text(line, RIGHT, 34 + i * 11, headerSize, "bold", palette.teal, "right"));
    p.text(this.data.mode === "demonstration" ? "DEMO • FICTIONAL LEARNER" : (this.data.draft ? "ADMIN DRAFT • NOT FOR DISTRIBUTION" : "PRIVATE STUDENT RECORD"), RIGHT, header.length > 1 ? 58 : 47, 7, "bold", palette.muted, "right");
    if (this.data.draft) {
      const lines = wrapText(this.data.student.name, 220, 7.5, "bold");
      // Identify the learner on continuation pages as well as the first page.
      p.lines(lines.slice(0, 2), 122, 59, 7.5, "bold", palette.teal, 9);
    }
    p.line(M, 72, W);
    const kicker=h.kicker+(continued?" • CONTINUED":"");
    p.text(kicker, M, 91, 8, "bold", palette.gold);
    if(this.data.mode==="student")p.icon(section==="academic"?"book":section==="community"?"people":"route",M+measureText(kicker,8,"bold")+8,82,11,palette.gold);
    const compact = this.data.mode === "student" && (!this.comfortable || continued);
    p.text(h.title, M, compact ? 115 : 124, continued ? 21 : 25, "display");
    if (continued && this.data.mode==="student") {
      this.y=135;
      this.pages.push({section,sectionStarts:[section],commands:p.commands});
      return;
    }
    const subtitle = h.subtitle + (section === "academic" && this.data.mode === "demonstration" ? " | Illustrative data only" : "");
    const sublines = wrapText(subtitle, W, 9.2);
    p.lines(sublines, M, compact ? 135 : 146.2, 9.2, "regular", palette.muted, 12.5);
    this.y = (compact ? 154 : this.data.mode === "student" ? 166 : 160) + (sublines.length - 1) * 12.5;
    this.pages.push({ section, sectionStarts: [section], commands: p.commands });
  }

  ensure(height: number) {
    if (height > BOTTOM - 160) throw new Error("Report block is too large; split it before layout.");
    if (this.y + height <= BOTTOM) return false;
    this.start(this.section, true);
    return true;
  }

  add(block: Block, gap = 0) {
    const moved = this.ensure(block.height + gap);
    if (!moved) this.y += gap;
    const y = this.y;
    this.pages.at(-1)!.commands.push(...block.commands.map(command => ({ ...command, y: command.y + y })));
    this.y += block.height;
  }

  heading(title: string, note = "", gap = 0) {
    const live=this.data.mode==="student", roomy=live&&this.comfortable;
    const spacing=live?Math.max(gap,SUBSECTION_GAP):gap;
    const p = new Paint(), titleSize=roomy?12:11, noteSize=roomy?8:7.6;
    const noteWidth=note?Math.min(190,measureText(note,noteSize)+2):0;
    const titleX=live?32:11;
    const titleWidth=W-titleX-noteWidth-(note?16:0);
    const titleLines=wrapText(title,titleWidth,titleSize,"bold");
    const noteLines=note?wrapText(note,noteWidth,noteSize):[];
    const titleLeading=titleSize+3, noteLeading=noteSize+3;
    const firstBaseline=roomy?14:12;
    const ruleY=Math.max(roomy?24:21,firstBaseline+(titleLines.length-1)*titleLeading+9,firstBaseline+(noteLines.length-1)*noteLeading+7);
    const height=ruleY+(live?11:roomy?10:9);
    // Reserve the title and the first meaningful content area together.
    this.ensure(spacing+height+(live?30:25));
    p.rect(M,0,4,Math.max(roomy?19:17,ruleY-5),palette.gold,undefined,1.5);
    if(live)p.icon(subsectionIcon(title),M+11,firstBaseline-11,13,palette.teal);
    p.lines(titleLines,M+titleX,firstBaseline,titleSize,"bold",palette.ink,titleLeading);
    noteLines.forEach((line,i)=>p.text(line,RIGHT,firstBaseline-1+i*noteLeading,noteSize,"regular",palette.muted,"right"));
    p.line(M,ruleY,W);
    this.add(p.block(height),spacing);
  }

  // Make an unmistakable visual break even on continuation sheets. Never
  // reduce the gap to squeeze a major section into the previous page.
  liveSection(section: "community"|"roadmap", minSpace: number) {
    const titleSize=21, titleBaseline=39;
    const headingHeight=titleBaseline+SECTION_HEADING_BOTTOM;
    const required=Math.max(minSpace,SECTION_GAP+headingHeight+100);
    if (BOTTOM-this.y<required) { this.start(section); return; }
    this.section=section;
    const p=new Paint(),h=headings[section];
    p.line(M,0,W);
    p.text(h.kicker,M,17,8,"bold",palette.gold);
    p.icon(section==="community"?"people":"route",M,titleBaseline-18,18,palette.teal);
    p.text(h.title,M+27,titleBaseline,titleSize,"display",palette.teal);
    this.add(p.block(headingHeight),SECTION_GAP);
    const page=this.pages.at(-1)!;
    if(!page.sectionStarts.includes(section))page.sectionStarts.push(section);
  }

  finish(appendedPageCount = 0) {
    const count = this.pages.length + appendedPageCount;
    this.pages.forEach((page, index) => {
      const p = new Paint();
      p.line(M, 799, W);
      p.text(this.data.mode === "demonstration" ? "PRIVATE STUDENT RECORD  •  DESIGN DEMONSTRATION" : (this.data.draft ? "ADMIN DRAFT • NOT FOR DISTRIBUTION" : "PRIVATE STUDENT RECORD"), M, 814, 7, "regular", palette.muted);
      p.text(`${index + 1} / ${count}`, RIGHT, 815, 8, "bold", palette.ink, "right");
      page.commands.push(...p.commands);
    });
    return this.pages;
  }
}

// Each table is composed of individual measurable rows. A long cell is split
// across continuation rows and the header is repeated on every overflow page.
function table(flow: PageFlow, headers: string[], widths: number[], rows: { cells: string[]; minHeight?: number }[], accents?: string[]) {
  const roomy=flow.comfortable;
  const padding = roomy?9:8, size = roomy?9.1:8.9, leading = roomy?12.7:12.1;
  const h = new Paint();
  const headLines = headers.map((label, i) => wrapText(label, widths[i] - padding * 2, 7.8, "bold"));
  const headerHeight = Math.max(23, (roomy?15:12) + Math.max(...headLines.map(lines => lines.length)) * 10.6);
  h.rect(M, 0, W, headerHeight, palette.teal);
  let x = M;
  headLines.forEach((lines, i) => {
    if(accents?.[i])h.rect(x,0,widths[i],2.5,accents[i]);
    h.lines(lines, x + padding, roomy?15:13.8, 7.8, "bold", palette.white, 10.6);
    x += widths[i];
  });
  const header = h.block(headerHeight);
  const first=rows[0];
  const firstLines=first ? Math.max(...first.cells.map((cell,i)=>wrapText(cell,widths[i]-padding*2,size,i===0?"bold":"regular").length)) : 1;
  const firstHeight=Math.max(first?.minHeight??33,(roomy?15:12)+Math.min(firstLines,26)*leading);
  flow.ensure(headerHeight + firstHeight);
  flow.add(header);
  rows.forEach((row, index) => {
    const cells = row.cells.map((cell, i) => wrapText(cell, widths[i] - padding * 2, size, i === 0 ? "bold" : "regular"));
    const longest = Math.max(...cells.map(lines => lines.length));
    for (let offset = 0; offset < longest; offset += 26) {
      const lines = cells.map(items => items.slice(offset, offset + 26));
      const height = Math.max(offset ? 30 : row.minHeight ?? 33, (roomy?15:12) + Math.max(...lines.map(items => items.length)) * leading);
      const p = new Paint();
      p.rect(M, 0, W, height, index % 2 === 0 ? palette.offWhite : palette.white);
      let cellX = M;
      lines.forEach((items, i) => { p.lines(items, cellX + padding, roomy?17:15.6, size, i === 0 ? "bold" : "regular", palette.ink, leading); cellX += widths[i]; });
      p.line(M, height, W);
      if (flow.ensure(height)) flow.add(header);
      // Header plus a chunk is bounded well below a whole continuation page.
      flow.add(p.block(height));
    }
  });
}

function labelledText(flow: PageFlow, label: string, value: string, options: { labelWidth?: number; minHeight?: number; size?: number; gap?: number; x?: number } = {}) {
  const labelWidth = options.labelWidth ?? 107, x = options.x ?? M, size = options.size ?? 9;
  const width = RIGHT - x - labelWidth;
  const texts = wrapText(value, width, size), labels = wrapText(label, labelWidth - 9, 9, "bold");
  const max = Math.max(texts.length, labels.length);
  const leading = size * 1.36;
  for (let offset = 0; offset < max; offset += 32) {
    const p = new Paint();
    const v = texts.slice(offset, offset + 32), l = labels.slice(offset, offset + 32);
    if (offset && !l.length) l.push("Continued");
    p.lines(l, x, 9.5, 9, "bold", palette.teal, 12.2);
    p.lines(v, x + labelWidth, 9.5, size, "regular", palette.ink, leading);
    flow.add(p.block(Math.max(options.minHeight ?? 19.3, Math.max(v.length, l.length) * Math.max(leading, 12.2) + 5)), offset ? 0 : options.gap ?? 0);
  }
}

function paragraph(flow: PageFlow, value: string, size = 8, color = palette.muted, gap = 0, font: Font = "regular") {
  const lines = wrapText(value, W, size, font), leading = size * 1.36;
  for (let offset = 0; offset < lines.length; offset += 36) {
    const p = new Paint(), chunk = lines.slice(offset, offset + 36);
    p.lines(chunk, M, size + 1, size, font, color, leading);
    flow.add(p.block(chunk.length * leading + 2), offset ? 0 : gap);
  }
}

function assessmentText(item: DepartmentAssessment) {
  const ratio = recordedRatio(item.obtainedMarks, item.maximumMarks);
  const parts = [];
  if (ratio) parts.push(`${number(ratio.numerator)} / ${number(ratio.denominator)}`);
  const percentage = ratio?.percentage ?? (validPercentage(item.percentage) ? item.percentage : undefined);
  if (percentage !== undefined) parts.push(percent(percentage) + (item.assessmentLabel ? ` (${item.assessmentLabel})` : ""));
  if (item.qualitativeResult) parts.push(item.qualitativeResult);
  return parts.join(" • ") || "Not assessed";
}

/** Actual academic marks get a visual score track. Qualitative and religious
 * observations never get a numeric bar. Evidence and all result text remain. */
function liveAssessmentCards(flow: PageFlow, assessments: DepartmentAssessment[]) {
  flow.heading("Academic assessment", "Verified recorded results", 9);
  const roomy=flow.comfortable, labelW=132, resultW=138, pad=roomy?11:9;
  const size=roomy?9.3:9, leading=roomy?13:12;
  assessments.forEach((item,index)=>{
    const style=departmentStyle(item.department);
    const ratio=recordedRatio(item.obtainedMarks,item.maximumMarks);
    const score=ratio?.percentage ?? (validPercentage(item.percentage)?item.percentage:undefined);
    const label=wrapText(item.label,labelW-2*pad,size,"bold");
    const result=wrapText(assessmentText(item),resultW-2*pad,size,"bold");
    const evidence=wrapText(item.evidence??"",W-labelW-resultW-2*pad,size);
    const longest=Math.max(label.length,result.length,evidence.length);
    for(let off=0;off<longest;off+=24){
      const p=new Paint(), l=label.slice(off,off+24), r=result.slice(off,off+24), e=evidence.slice(off,off+24);
      const hasBar=off===0&&score!==undefined;
      const resultHeight=r.length*leading+(hasBar?8:0);
      const height=Math.max(roomy?45:37, Math.max(l.length*leading,e.length*leading,resultHeight)+(roomy?17:13));
      p.rect(M,0,W,height,palette.white,palette.border,5);
      p.rect(M,0,3,height,style.accent);
      p.rect(M+labelW,7,.6,height-14,palette.border);
      p.rect(M+labelW+resultW,7,.6,height-14,palette.border);
      p.lines(l,M+pad,roomy?15:13,size,"bold",style.accent,leading);
      p.lines(r,M+labelW+pad,roomy?15:13,size,"bold",palette.ink,leading);
      p.lines(e,M+labelW+resultW+pad,roomy?15:13,size,"regular",palette.ink,leading);
      if(hasBar){
        const x=M+labelW+pad,y=height-10,w=resultW-2*pad;
        p.rect(x,y,w,4,palette.track,undefined,2);
        if(score!==undefined&&score>0)p.rect(x,y,w*score/100,4,style.accent,undefined,2);
      }
      flow.add(p.block(height),index||off?8:0);
    }
  });
}

function homeworkText(evaluation: TeacherEvaluation) {
  const score = supportedHomeworkPercentage(evaluation);
  return score === undefined ? "Not assessed" : `${percent(score)}\n${evaluation.homeworkBasis === "RECORDED_GRADES" ? "Recorded grades" : "Teacher rubric"}`;
}

function academicPage(flow: PageFlow, data: StudentReportData) {
  flow.start("academic");
  const fields = data.mode === "student" ? [
    ["STUDENT", data.student.name],
    ["PROGRAMMES", data.roadmaps.map(section => section.label).join("\n")],
    ["REPORTING PERIOD", data.term.reportingPeriod],
  ] : [
    ["STUDENT", present(data.student.name)],
    [data.enrolledDepartments && !data.enrolledDepartments.includes("arabic") ? "PROGRAMMES" : "ARABIC CLASS", data.enrolledDepartments && !data.enrolledDepartments.includes("arabic") ? data.roadmaps.map(section => section.label).join(", ") : present(data.student.assignedArabicClass)],
    ["REPORTING PERIOD", present(data.term.reportingPeriod)],
  ];
  // Extra-long names/periods flow into additional blocks rather than clipping.
  const fieldLines = fields.map(([, value]) => wrapText(value, W / 3 - 24, 10, "bold"));
  const max = Math.max(...fieldLines.map(lines => lines.length));
  for (let off = 0; off < max; off += 25) {
    const p = new Paint(), lines = fieldLines.map(item => item.slice(off, off + 25));
    const height = Math.max(53, 29 + Math.max(...lines.map(item => item.length)) * 14);
    p.rect(M, 0, W, height, palette.cream, palette.border, 7);
    fields.forEach(([label], i) => {
      const x = M + 12 + i * W / 3;
      p.text(label, x, 16.5, 7.5, "bold", palette.muted);
      p.lines(lines[i], x, 34, 10, "bold", palette.ink, 14);
    });
    flow.add(p.block(height), off ? 7 : 0);
  }

  // Preparation checks belong to the authenticated admin page, never the report.
  if (data.mode === "student" && data.student.assignedArabicClass) {
    labelledText(flow, "Arabic class", data.student.assignedArabicClass, { size: 8.6, gap: 5, minHeight: 17 });
  }
  const assessments: DepartmentAssessment[] = data.mode === "student"
    ? data.assessments.filter(item => (!data.enrolledDepartments || data.enrolledDepartments.includes(item.department)) && (recordedRatio(item.obtainedMarks,item.maximumMarks)?.denominator || validPercentage(item.percentage) || item.qualitativeResult))
    : data.assessments.length ? data.assessments : [{ department: "unrecorded", label: "Not recorded" }];
  if (assessments.length && data.mode==="student") liveAssessmentCards(flow,assessments);
  else if (assessments.length) {
    flow.heading("Academic assessment", "Verified recorded results", 9);
    table(flow, ["Department", "Result", "Assessment"], [135, 120, W - 255], assessments.map(item => ({
      cells: [item.label, data.mode === "student" && !recordedRatio(item.obtainedMarks,item.maximumMarks) && !validPercentage(item.percentage) && !item.qualitativeResult ? "No assessment recorded" : assessmentText(item), data.mode === "student" && !recordedRatio(item.obtainedMarks,item.maximumMarks) && !validPercentage(item.percentage) && !item.qualitativeResult ? "" : item.evidence ?? ""], minHeight: 27,
    })));
  }
  if (data.mode === "student") {
    if (!assessments.length) paragraph(flow,"No verified academic assessment recorded for this term.",8.6,palette.muted,7);
    liveTeacherReviews(flow, data);
    return;
  }

  flow.heading("Teacher evaluation", "Actual questionnaire response options", 12);
  const evaluations: TeacherEvaluation[] = data.evaluations.length ? data.evaluations : [{ department: "unrecorded", departmentLabel: "No submitted evaluation" }];
  const label = (e: TeacherEvaluation) => e.departmentLabel + (e.teacherName ? "\n" + e.teacherName : "");
  for (let i = 0; i < evaluations.length; i += 3) {
    const entries = evaluations.slice(i, i + 3);
    const labels = [
      ["Character & Adab", ...entries.map(item => present(item.character))],
      ["Personal Development", ...entries.map(item => present(item.development))],
      ["Qabila & Community", ...entries.map(item => present(item.community))],
      ["Homework Assessment", ...entries.map(item => present(item.homework))],
      ["Homework % (if given)", ...entries.map(homeworkText)],
    ];
    if (i) flow.heading("Teacher evaluation (continued)", "Additional submitted responses", 12);
    table(flow, ["Area", ...entries.map(label)], [136, ...entries.map(() => (W - 136) / entries.length)], labels.map((cells, index) => ({
      cells, minHeight: [38, 31, 35, 38, 39][index],
    })));
  }

  flow.heading("Teacher remarks & next steps", data.mode === "demonstration" ? "Illustrative remarks" : "Submitted teacher remarks", 12);
  for (const item of evaluations) {
    const title = item.departmentLabel + (item.teacherName ? " • " + item.teacherName : "");
    if (data.draft) {
      const lines = wrapText(present(item.remarks), W - 20, 8.7);
      for (let offset = 0; offset < lines.length; offset += 25) {
        const body = lines.slice(offset, offset + 25), p = new Paint();
        const titles = wrapText(title + (offset ? " • Continued" : ""), W - 20, 9, "bold");
        const top = 14 + titles.length * 12;
        const height = top + body.length * 12 + 6;
        p.rect(M, 0, W, height, palette.offWhite, palette.border, 5);
        p.lines(titles, M + 10, 13, 9, "bold", palette.teal, 12);
        p.lines(body, M + 10, top, 8.7, "regular", palette.ink, 12);
        flow.add(p.block(height), offset ? 4 : 6);
      }
    } else labelledText(flow, item.departmentLabel + (item.teacherName ? "\n" + item.teacherName : ""), present(item.remarks), { x: M + 2, labelWidth: 107 });
  }
  const homework = recordedRatio(data.homework?.submitted, data.homework?.assigned);
  const p = new Paint(); p.line(M, 0, W);
  flow.add(p.block(6), 0);
  paragraph(flow, homework ? `Portal homework submissions: ${number(homework.numerator)} / ${number(homework.denominator)} recorded assignments${homework.percentage !== undefined ? ` (${percent(homework.percentage)})` : ""}.` : data.homeworkSubmittedCount !== undefined ? `Portal homework: ${number(data.homeworkSubmittedCount)} distinct submitted assignments recorded. Assigned total unavailable.` : "Portal homework submissions: Not recorded.", 8.4, palette.teal, 0, "bold");
  paragraph(flow, "Progress is based on academic evidence and observed behaviour, not a combined rank.", 8, palette.muted, 2);
}

/** Live report: show only submitted evaluations. A compact comparison is followed
 * by balanced remark cards. Long remarks flow onto continuation pages intact. */
function liveTeacherReviews(flow: PageFlow, data: StudentReportData) {
  const evaluations = data.evaluations.filter(e => !data.enrolledDepartments || data.enrolledDepartments.includes(e.department));
  if (evaluations.length) {
    flow.heading("Teacher evaluations", "", 10);
    for (let i = 0; i < evaluations.length; i += 3) {
      const entries = evaluations.slice(i, i + 3);
      const rows = [
        ["Character & Adab", ...entries.map(e => e.character ?? "")],
        ["Personal Development", ...entries.map(e => e.development ?? "")],
        ["Qabila & Community", ...entries.map(e => e.community ?? "")],
        ["Homework Assessment", ...entries.map(e => e.homework ?? "")],
        ["Homework %", ...entries.map(e => supportedHomeworkPercentage(e) === undefined ? "" : homeworkText(e))],
      ].filter(row => row.slice(1).some(Boolean));
      if (rows.length) table(flow, ["Area", ...entries.map(e => e.departmentLabel + (e.teacherName ? "\n" + e.teacherName : ""))],
        [116, ...entries.map(() => (W - 116) / entries.length)], rows.map(cells => ({ cells, minHeight: 22 })), ["",...entries.map(e=>departmentStyle(e.department).accent)]);
    }
    const remarks = evaluations.filter(e => e.remarks?.trim());
    if (remarks.length) {
      // Full-width, compact feedback bands avoid wasting height beside longer
      // remarks. Every submitted word is retained; long comments flow intact.
      flow.ensure(125);
      flow.heading("Teacher remarks & next steps", "", 8);
      for (const e of remarks) {
        // Keep all words and paragraph breaks, but avoid a full blank
        // line between paragraphs in longer comments.
        const long = e.remarks!.length > 450;
        const size = long ? 8.8 : (flow.comfortable ? 9.6 : 9.2);
        const leading = long ? 11.8 : (flow.comfortable ? 13.6 : 12.5);
        const style=departmentStyle(e.department), gap=flow.comfortable?15:13, pad=flow.comfortable?15:13;
        const lines=wrapText(e.remarks!.replace(/\n[ \t]*\n+/g,"\n"),W-2*pad-2,size);
        const fullTitle = wrapText(e.departmentLabel+(e.teacherName?" | "+e.teacherName:""),W-2*pad-22,flow.comfortable?10:9.6,"bold");
        const fullHeight=(flow.comfortable?23:18)+fullTitle.length*11.7+lines.length*leading+(flow.comfortable?7:4)+gap+4;
        // Keep ordinary remarks intact on a single A4 sheet.
        if(fullHeight<=BOTTOM-160 && BOTTOM-flow.y<fullHeight)flow.start("academic",true);
        let offset=0;
        while(offset<lines.length) {
          const title=wrapText(e.departmentLabel+(e.teacherName?" | "+e.teacherName:"")+(offset?" | Continued":""),W-2*pad-22,flow.comfortable?10:9.6,"bold");
          const top=(flow.comfortable?23:18)+title.length*11.7;
          const bottom=flow.comfortable?7:4;
          const minimum=Math.min(3,lines.length-offset);
          if(BOTTOM-flow.y<top+minimum*leading+gap+bottom+4)flow.start("academic",true);
          let capacity=Math.max(1,Math.floor((BOTTOM-flow.y-top-gap-bottom-4)/leading));
          const trailing=lines.length-offset-capacity;
          if(trailing>0&&trailing<3&&capacity>5)capacity-=3-trailing;
          const chunk=lines.slice(offset,offset+capacity), height=top+chunk.length*leading+bottom;
          const p=new Paint();
          p.rect(M,0,W,height,style.background,palette.border,5);
          p.rect(M,0,3,height,style.accent);
          p.icon(departmentIcon(e.department),M+pad,flow.comfortable?7:4,13,style.accent);
          p.lines(title,M+pad+20,flow.comfortable?17:14,flow.comfortable?10:9.6,"bold",style.accent,11.7);
          p.lines(chunk,M+pad,top-1,size,"regular",palette.ink,leading);
          flow.add(p.block(height),gap);
          offset+=chunk.length;
        }
      }
    }
  }
  const homework=recordedRatio(data.homework?.submitted,data.homework?.assigned);
  if (homework || data.homeworkSubmittedCount !== undefined) {
    flow.heading("Recorded homework", "", 10);
    paragraph(flow, homework ? `${number(homework.numerator)} / ${number(homework.denominator)} recorded assignments submitted${homework.percentage !== undefined ? ` (${percent(homework.percentage)})` : ""}.` : `${number(data.homeworkSubmittedCount)} distinct submitted assignments recorded.`,9,palette.teal,0,"bold");
  }
}

function metricCards(flow: PageFlow, metrics: { label: string; value: string; note: string }[]) {
  const cardWidth = (W - 9 * (metrics.length-1)) / metrics.length;
  const notes = metrics.map(m => wrapText(m.note, cardWidth - 22, 7.7));
  const values = metrics.map(m => wrapText(m.value, cardWidth - 22, m.value === "Not recorded" ? 12 : 23, "bold"));
  const live=flow.data.mode==="student";
  const labels=metrics.map(m=>wrapText(m.label,cardWidth-(live?42:22),8,"bold"));
  const labelExtra=Math.max(0,...labels.map(l=>(l.length-1)*10));
  const height = labelExtra+Math.max(flow.comfortable?84:77, ...notes.map((lines, i) => 47 + (values[i].length - 1) * 28 + lines.length * 10.6 + 8));
  const p = new Paint();
  metrics.forEach((metric, i) => {
    const x = M + (cardWidth + 9) * i;
    const fill=metric.label==="QABILA CREDITS"?palette.cream:metric.label==="CHARACTER BADGES"?palette.paleTeal:palette.offWhite;
    p.rect(x, 0, cardWidth, height, fill, palette.border, 7);
    if(flow.data.mode==="student")p.rect(x+11,4,25,2,i===0?palette.gold:palette.teal,undefined,1);
    if(live)p.icon(metric.label==="QABILA CREDITS"?"people":"award",x+cardWidth-25,8,14,palette.teal);
    p.lines(labels[i], x + 11, 16, 8, "bold", palette.muted,10);
    p.lines(values[i], x + 11, 43+labelExtra, metric.value === "Not recorded" ? 12 : 23, "bold", palette.ink, 28);
    p.lines(notes[i], x + 11, 57.7 + labelExtra + (values[i].length - 1) * 28, 7.7, "regular", palette.muted, 10.6);
  });
  flow.add(p.block(height), 11);
}

function contributionBreakdown(flow: PageFlow, community: NonNullable<StudentReportData["community"]>) {
  const rows = community.contributions;
  // Keep a chart and its key on the same sheet when the whole group fits.
  // The labels must not be separated from an otherwise meaningless bar.
  if(flow.data.mode==="student"&&rows?.length){
    const size=flow.comfortable?8.7:8.4;
    let legend=0;
    for(let i=0;i<rows.length;i+=2)legend+=Math.max(flow.comfortable?23:20,...rows.slice(i,i+2).map(row=>wrapText(row.label,W/2-65,size).length*12+4));
    const required=SUBSECTION_GAP+(flow.comfortable?38:35)+16+legend;
    if(required<=BOTTOM-160)flow.ensure(required);
  }
  flow.heading("Contribution breakdown", "Term credits • no double-counting", 14);
  if (!rows?.length) { paragraph(flow, "No categorized contribution records available.", 8.5); return; }
  const total = community.netPoints, sum = rows.reduce((a, b) => a + b.points, 0);
  if (total !== undefined && total > 0 && rows.every(r => Number.isFinite(r.points) && r.points >= 0) && Math.abs(sum - total) < 0.0001) {
    const p = new Paint(); let x = M;
    rows.forEach((row, i) => { const width = W * row.points / total; if (width > 0) p.rect(x, 0, width, 9, palette.contribution[i % palette.contribution.length]); x += width; });
    flow.add(p.block(9));
  } else {
    // Signed categories remain visible without a misleading proportional bar.
  }
  for (let i = 0; i < rows.length; i += 2) {
    const p = new Paint(), colW = W / 2, entries = rows.slice(i, i + 2);
    const size=flow.data.mode==="student"?(flow.comfortable?8.7:8.4):8.1;
    const labels = entries.map(row => wrapText(row.label, colW - 65, size));
    const height = Math.max(flow.comfortable?23:20, ...labels.map(lines => lines.length * 12 + 4));
    entries.forEach((row, j) => {
      const x = M + j * colW;
      p.rect(x, 3, 8, 8, palette.contribution[(i + j) % palette.contribution.length], undefined, 1.5);
      p.lines(labels[j], x + 14, 9, size, "regular", palette.ink, 12);
      p.text(number(row.points), x + colW - 11, 8.4, 8.4, "bold", palette.ink, "right");
    });
    flow.add(p.block(height), i === 0 ? 7 : 0);
  }
}

function trackerCards(flow: PageFlow, c: NonNullable<StudentReportData["community"]>) {
  flow.heading("Private habit tracker", "Only submitted / recorded days", 7);
  const cw = (W - 10) / 2, sx = M + 12, fx = M + cw + 10 + 12;
  const sunnah = c.sunnah, fardh = c.fardh;
  const ratioS = recordedRatio(sunnah?.markedComplete, sunnah?.recordedOpportunities), ratioF = recordedRatio(fardh?.markedComplete, fardh?.recordedOpportunities);
  const hasSunnahDays = sunnah?.recordedDays !== undefined && Number.isFinite(sunnah.recordedDays) && sunnah.recordedDays >= 0;
  const hasFardhDays = fardh?.recordedDays !== undefined && Number.isFinite(fardh.recordedDays) && fardh.recordedDays >= 0;
  const prayers = fardh?.prayers ?? [];
  // The standard grid has five prayers; additional recorded categories are
  // presented in separate rows rather than condensed or discarded.
  const prayerGroups = Math.ceil(prayers.length / 5);
  const cardHeight = Math.max(137, 137 + Math.max(0, prayerGroups - 1) * 27);
  const p = new Paint();
  p.rect(M, 0, cw, cardHeight, palette.cream, palette.border, 7);
  p.rect(M + cw + 10, 0, cw, cardHeight, palette.offWhite, palette.border, 7);
  p.text("SUNNAH TRACKER", sx, 19, 9, "bold", palette.teal);
  p.text("FARDH TRACKER", fx, 19, 9, "bold", palette.teal);
  function days(x: number, value: number | undefined, recorded: boolean, label: string) {
    if (!recorded) { p.text("Not recorded", x, 42, 12, "bold"); return; }
    const n = number(value);
    p.text(n, x, 46, 22, "bold");
    p.text(label, x + measureText(n, 22, "bold") + 13, 41.5, 8.5, "regular", palette.muted);
  }
  days(sx, sunnah?.recordedDays, hasSunnahDays, "days submitted");
  days(fx, fardh?.recordedDays, hasFardhDays, "days recorded");
  p.text(ratioS ? `${number(ratioS.numerator)} / ${number(ratioS.denominator)} tasks marked complete` : "No submitted task records available", sx, 65.7, 8.7, "bold");
  p.text(ratioF ? `${number(ratioF.numerator)} / ${number(ratioF.denominator)} prayers marked complete` : "No prayer records available", fx, 65.7, 8.7, "bold");
  if (ratioS?.percentage !== undefined) {
    p.rect(sx, 75, cw - 24, 6, palette.track, undefined, 3);
    if (ratioS.percentage > 0) p.rect(sx, 75, (cw - 24) * ratioS.percentage / 100, 6, palette.gold, undefined, 3);
    p.text(`${percent(ratioS.percentage)} of tasks on submitted checklists`, sx, 92, 8, "regular", palette.muted);
  } else p.text("Only submitted checklists are included.", sx, 92, 8, "regular", palette.muted);
  const credits = [sunnah?.submissionCredit !== undefined ? "Submission credit " + number(sunnah.submissionCredit) : "", sunnah?.taskCredit !== undefined ? "task credit " + number(sunnah.taskCredit) : ""].filter(Boolean);
  p.text(credits.join("  +  ") || "Submission/task credits not recorded", sx, cardHeight - 25.3, 7.7);
  p.text(sunnah?.recordedPoints !== undefined ? number(sunnah.recordedPoints) + " points recorded" : "Points not recorded", sx, cardHeight - 11.5, 8.5, "bold", palette.teal);
  if (!prayers.length) p.text("Prayer-wise records not available", fx, 88, 8, "regular", palette.muted);
  prayers.forEach((prayer, i) => {
    const center = fx + ((i % 5) + 0.5) * (cw - 24) / 5, y = 82 + Math.floor(i / 5) * 27;
    const ratio = recordedRatio(prayer.markedComplete, prayer.recorded);
    p.text(prayer.prayer, center, y, 7, "regular", palette.muted, "center");
    p.text(ratio ? `${number(ratio.numerator)}/${number(ratio.denominator)}` : "N/R", center, y + 15.3, 8.3, "bold", palette.ink, "center");
  });
  p.text(fardh?.recordedPoints !== undefined ? number(fardh.recordedPoints) + " points recorded" : "Points not recorded", fx, cardHeight - 11.5, 8.5, "bold", palette.teal);
  flow.add(p.block(cardHeight));
}

function recognitionDescription(item: Recognition, family = false) {
  const count = item.count ?? 1;
  return [`${count} ${family ? "linked family " : ""}award${count === 1 ? "" : "s"}`, item.week, item.reason, item.childPointsNote].filter(Boolean).join(" • ");
}

function communityPage(flow: PageFlow, data: StudentReportData) {
  flow.start("community");
  const c = data.community ?? {};
  const names = wrapText(present(c.qabilaName), W * .61 - 24, 13, "bold");
  const roles = wrapText(present(c.role), W * .39 - 24, 11, "bold");
  const max = Math.max(names.length, roles.length);
  for (let off = 0; off < max; off += 25) {
    const p = new Paint(), n = names.slice(off, off + 25), r = roles.slice(off, off + 25);
    const height = Math.max(50, 27 + Math.max(n.length * 17, r.length * 15));
    p.rect(M, 0, W, height, palette.paleTeal, palette.border, 7);
    p.text("QABILA", M+12, 19, 8, "bold", palette.muted);
    p.lines(n, M+12, 37, 13, "bold", palette.teal, 17);
    p.text(data.mode === "demonstration" ? "ROLE DURING TERM (DEMO)" : (data.draft ? "CURRENT RECORDED ROLE" : "ROLE DURING TERM"), RIGHT-12, 19, 8, "bold", palette.muted, "right");
    r.forEach((line, i) => p.text(line, RIGHT-12, 36+i*15, 11, "bold", palette.ink, "right"));
    flow.add(p.block(height), off ? 7 : 0);
  }
  const awardCount = c.weeklyRecognition?.reduce((total, award) => total + (award.count ?? 1), 0);
  const badgeCount = c.badges?.length, types = c.badges ? new Set(c.badges.map(b => b.title)).size : undefined;
  metricCards(flow, [
    { label: "QABILA CREDITS", value: number(c.netPoints), note: "Net recorded term points" },
    { label: "CHARACTER BADGES", value: number(badgeCount), note: badgeCount === undefined ? "No badge records available" : `${badgeCount} earned badges / ${types} types` },
    { label: "WEEKLY RECOGNITION", value: number(awardCount), note: c.weeklyRecognition?.length ? [...new Set(c.weeklyRecognition.map(a => a.title))].join(" / ") : "No award records available" },
  ]);
  contributionBreakdown(flow,c);
  trackerCards(flow,c);
  flow.heading("Recognition & participation", data.mode === "demonstration" ? "Illustrative award evidence" : "Recorded award evidence", 12);
  if (c.badges?.length) {
    const titles = [...new Set(c.badges.map(b=>b.title))];
    let p = new Paint(), x = M, rowHeight = 20;
    const flush = () => { if (p.commands.length) flow.add(p.block(rowHeight), 0); p = new Paint(); x = M; rowHeight = 20; };
    for (const title of titles) {
      const width = Math.min(W, measureText(title,8.1,"bold") + 18);
      const lines = wrapText(title,width-18,8.1,"bold");
      if (x + width > RIGHT + .01) { flush(); flow.y += 7; }
      const height = Math.max(20, 9 + lines.length*11);
      p.rect(x,0,width,height,palette.cream,palette.border,5);
      p.lines(lines,x+9,12.1,8.1,"bold",palette.ink,11);
      rowHeight = Math.max(rowHeight,height);
      x += width + 7;
    }
    flush();
  } else paragraph(flow, "Character badge records not available.", 8.5);
  for (const badge of c.badges ?? []) if (badge.reason) labelledText(flow,badge.title,badge.reason,{labelWidth:124,size:8.7});
  const weekly = c.weeklyRecognition?.length ? c.weeklyRecognition : [{title:"Weekly recognition",reason:"Not recorded"}];
  const family = c.linkedFamilyRecognition?.length ? c.linkedFamilyRecognition : [{title:"Linked family award",reason:"Not recorded"}];
  weekly.forEach((item,i)=>labelledText(flow,item.title,c.weeklyRecognition?.length ? recognitionDescription(item) : present(item.reason),{labelWidth:124,minHeight:27,size:8.7,gap:i===0?6:0}));
  family.forEach(item=>labelledText(flow,item.title,c.linkedFamilyRecognition?.length ? recognitionDescription(item,true) : present(item.reason),{labelWidth:124,minHeight:27,size:8.7}));
  const participation = c.participation;
  const participationParts = [
    participation?.qabilaChatDays !== undefined ? `${number(participation.qabilaChatDays)} active Qabila chat days` : "",
    participation?.classEvents !== undefined ? `${number(participation.classEvents)} recorded positive class participation events` : "", participation?.otherRecorded,
  ].filter(Boolean);
  labelledText(flow,"Community participation",participationParts.join(" • ") + (participationParts.length ? "." : "Not recorded"),{labelWidth:124,minHeight:27,size:8.7});
  const p = new Paint(); p.line(M,0,W); flow.add(p.block(5),0);
  paragraph(flow,"Tracker data is self/family-reported. Missing entries do not mean a missed prayer or lack of effort. Participation counts reflect available portal records only.",7.7,palette.muted,0);
}

function liveBadgeChips(flow: PageFlow, titles: string[]) {
  const size=flow.comfortable?9:8.2, pad=9, gap=6;
  let p=new Paint(),x=M,rowHeight=0;
  const flush=()=>{if(p.commands.length)flow.add(p.block(rowHeight),4);p=new Paint();x=M;rowHeight=0;};
  for(const title of titles){
    const width=Math.min(W,measureText(title,size,"bold")+2*pad+1);
    const lines=wrapText(title,width-2*pad,size,"bold");
    if(x+width>RIGHT+.01)flush();
    const height=Math.max(20,10+lines.length*(size+3));
    p.rect(x,0,width,height,palette.cream,palette.border,5);
    p.lines(lines,x+pad,13,size,"bold",palette.teal,size+3);
    rowHeight=Math.max(rowHeight,height);x+=width+gap;
  }
  flush();
}

/** Side-by-side, factual tracker summaries always show only recorded values.
 * No tracker completion score, grade or unrecorded day enters a chart. */
function liveTrackerPanels(flow: PageFlow, trackers: {title:string; icon:ReportIcon; days?:number; points?:number; details:string[]; prayers?:PrayerRecord[]}[]) {
  if(!trackers.length)return;
  const gap=12, cw=(W-gap*(trackers.length-1))/trackers.length, pad=12;
  const size=flow.comfortable?9.2:8.8, leading=flow.comfortable?12.5:11.8;
  const details=trackers.map(t=>t.details.flatMap(d=>wrapText(d,cw-2*pad,size)));
  const longest=Math.max(1,...details.map(d=>d.length));
  for(let off=0;off<longest;off+=22){
    const p=new Paint(), chunks=details.map(d=>d.slice(off,off+22));
    const top=off?32:62;
    const isLast=off+22>=longest;
    const prayerWidth=(cw-2*pad)/5;
    const grids=trackers.map(t=>isLast?(t.prayers??[]).reduce<{label:string[];value:string[]}[][]>((rows,prayer,i)=>{
      const group=Math.floor(i/5);if(!rows[group])rows[group]=[];
      rows[group].push({label:wrapText(prayer.prayer,prayerWidth-4,7.4),value:wrapText(recordedRatio(prayer.markedComplete,prayer.recorded)?number(prayer.markedComplete)+"/"+number(prayer.recorded):"Not recorded",prayerWidth-4,8.2,"bold")});return rows;
    },[]):[]);
    const rowHeight=(row:{label:string[];value:string[]}[])=>Math.max(...row.map(cell=>cell.label.length*9+cell.value.length*10+10));
    const gridsHeight=grids.map(rows=>rows.length?4+rows.reduce((sum,row)=>sum+rowHeight(row),0):0);
    const height=top+Math.max(...chunks.map((c,i)=>c.length*leading+gridsHeight[i]))+7;
    trackers.forEach((t,i)=>{
      const x=M+i*(cw+gap), accent=t.icon==="sun"?palette.gold:palette.teal;
      p.rect(x,0,cw,height,t.icon==="sun"?palette.cream:palette.paleTeal,palette.border,7);
      p.icon(t.icon,x+pad,8,15,accent);
      p.text(t.title+(off?" (continued)":""),x+pad+22,20,10.6,"bold",palette.teal);
      if(!off){
        const counts=[{label:"Days logged",value:t.days},{label:"Recorded points",value:t.points}].filter(m=>m.value!==undefined);
        const colW=(cw-2*pad)/Math.max(counts.length,1);
        counts.forEach((m,j)=>{
          const dx=x+pad+j*colW, val=number(m.value);
          let valueSize=18;
          while(measureText(val,valueSize,"bold")>colW-6&&valueSize>9)valueSize-=1;
          p.text(val,dx,39,valueSize,"bold",palette.ink);
          p.text(m.label,dx,50,7.8,"regular",palette.muted);
          if(j)p.rect(dx-7,26,.6,25,palette.border);
        });
        p.line(x+pad,55,cw-2*pad);
      }
      p.lines(chunks[i],x+pad,top+2,size,"regular",palette.ink,leading);
      let gy=top+chunks[i].length*leading+3;
      for(const row of grids[i]){
        const rh=rowHeight(row);
        row.forEach((cell,j)=>{
          const cx=x+pad+j*prayerWidth;
          p.rect(cx+1,gy,prayerWidth-2,rh-2,palette.white,undefined,3);
          const center=cx+prayerWidth/2;
          cell.label.forEach((label,l)=>p.text(label,center,gy+9+l*9,7.4,"regular",palette.muted,"center"));
          cell.value.forEach((value,l)=>p.text(value,center,gy+cell.label.length*9+9+l*10,8.2,"bold",palette.ink,"center"));
        });
        gy+=rh;
      }
    });
    if(!off){
      // Keep both summaries, their heading and the explanatory note together.
      flow.ensure(SUBSECTION_GAP+34+height+22);
      flow.heading("Habit tracker records","Submitted entries only",12);
    }
    flow.add(p.block(height),off?6:0);
  }
}

function liveRecognitionCard(flow: PageFlow, award: Recognition, family=false) {
  const size=9.5,leading=13;
  const title=wrapText(award.title,W-24,10,"bold");
  const detail=wrapText(recognitionDescription(award,family),W-24,size);
  for(let off=0;off<detail.length;off+=28){
    const p=new Paint(),chunk=detail.slice(off,off+28),top=16+title.length*12.5;
    const height=top+chunk.length*leading+5;
    p.rect(M,0,W,height,palette.offWhite,palette.border,5);
    p.rect(M,0,3,height,palette.gold);
    p.lines(title,M+12,14,10,"bold",palette.teal,12.5);
    p.lines(chunk,M+12,top,size,"regular",palette.ink,leading);
    flow.add(p.block(height),10);
  }
}

function liveCommunityPage(flow: PageFlow, data: StudentReportData) {
  const c=data.community;
  if (!c) return;
  const s=c.sunnah, f=c.fardh;
  const hasS=!!s && [s.recordedDays,s.markedComplete,s.recordedPoints,s.submissionCredit,s.taskCredit].some(n=>n!==undefined);
  const hasF=!!f && ([f.recordedDays,f.markedComplete,f.recordedPoints].some(n=>n!==undefined)||!!f.prayers?.length);
  const hasParticipation = c.participation && [c.participation.qabilaChatDays,c.participation.communityChatDays,c.participation.classEvents,c.participation.otherRecorded].some(v=>v!==undefined);
  if (!c.qabilaName && !c.role && c.netPoints===undefined && !c.contributions?.length && !c.badges?.length && !c.weeklyRecognition?.length && !c.linkedFamilyRecognition?.length && !hasS && !hasF && !hasParticipation) {return;}
  if(flow.pages.length===1 && (flow.y>420 || BOTTOM-flow.y<350)) flow.start("community");
  else flow.liveSection("community",240);
  if (c.qabilaName || c.role) {
    const p=new Paint(), left=c.qabilaName&&c.role?W*.64:W, right=W-left;
    const name=wrapText(c.qabilaName??"",left-24,flow.comfortable?14:13,"bold");
    const roles=wrapText(c.role??"",c.qabilaName?Math.max(right-24,120):W-24,10,"bold");
    const height=Math.max(flow.comfortable?56:48,28+Math.max(c.qabilaName?name.length*16:0,c.role?roles.length*14:0));
    p.rect(M,0,W,height,palette.paleTeal,palette.border,6);
    if(c.qabilaName){
      p.icon("people",M+12,5,13,palette.teal);
      p.text("QABILA",M+31,15,8,"bold",palette.muted);
      p.lines(name,M+12,32,flow.comfortable?14:13,"bold",palette.teal,16);
    }
    if(c.role){
      const x=c.qabilaName?M+left+12:M+12;
      if(c.qabilaName)p.rect(M+left,10,.6,height-20,palette.border);
      p.text("CURRENT RECORDED ROLE",x,15,7.8,"bold",palette.muted);
      p.lines(roles,x,32,10,"bold",palette.teal,14);
    }
    flow.add(p.block(height));
  }
  const metrics: {label:string;value:string;note:string}[]=[];
  if(c.netPoints!==undefined) metrics.push({label:"QABILA CREDITS",value:number(c.netPoints),note:"Net recorded term points"});
  if(c.badges?.length) metrics.push({label:"CHARACTER BADGES",value:number(c.badges.length),note:"Earned badges"});
  if(c.weeklyRecognition?.length) metrics.push({label:"WEEKLY RECOGNITION",value:number(c.weeklyRecognition.reduce((total,a)=>total+(a.count??1),0)),note:"Recorded awards"});
  if(metrics.length) metricCards(flow,metrics);
  if(c.contributions?.length) contributionBreakdown(flow,c);

  if(hasS||hasF) {
    const panels:Parameters<typeof liveTrackerPanels>[1]=[];
    const tracker=(title:string,icon:ReportIcon,t:NonNullable<typeof s>|NonNullable<typeof f>)=>{
      const details:string[]=[];
      const ratio=recordedRatio(t.markedComplete,t.recordedOpportunities);
      if(ratio)details.push(number(ratio.numerator)+" of "+number(ratio.denominator)+(icon==="sun"?" checklist tasks marked complete":" prayer entries marked complete"));
      const credit=["submissionCredit" in t && t.submissionCredit!==undefined?"Submission credit: "+number(t.submissionCredit):"","taskCredit" in t && t.taskCredit!==undefined?"Task credit: "+number(t.taskCredit):""].filter(Boolean);
      if(credit.length)details.push(credit.join("  |  "));
      const prayers="prayers" in t?t.prayers:undefined;
      if(t.recordedDays!==undefined||t.recordedPoints!==undefined||details.length||prayers?.length)panels.push({title,icon,days:t.recordedDays,points:t.recordedPoints,details,prayers});
    };
    if(hasS)tracker("Sunnah tracker","sun",s!);
    if(hasF)tracker("Fardh tracker","clock",f!);
    liveTrackerPanels(flow,panels);
    paragraph(flow,"Prayer tiles show entries marked complete / entries recorded. Records are self/family-reported. Missing entries do not indicate missed prayers or lack of effort.",8,palette.muted,7);
  }

  if(c.badges?.length||c.weeklyRecognition?.length||c.linkedFamilyRecognition?.length) {
    flow.heading("Recognition","Recorded awards",12);
    if(c.badges?.length) {
      const titles=[...new Set(c.badges.map(b=>b.title))];
      liveBadgeChips(flow,titles);
      for(const b of c.badges)if(b.reason)labelledText(flow,b.title,b.reason,{labelWidth:124,size:8.7});
    }
    for(const award of c.weeklyRecognition??[]) {
      if(flow.comfortable)liveRecognitionCard(flow,award);
      else labelledText(flow,award.title,recognitionDescription(award),{labelWidth:124,size:8.7,gap:4});
    }
    for(const award of c.linkedFamilyRecognition??[]) {
      if(flow.comfortable)liveRecognitionCard(flow,award,true);
      else labelledText(flow,award.title,recognitionDescription(award,true),{labelWidth:124,size:8.7,gap:4});
    }
  }

  if(hasParticipation) {
    const p=c.participation!;
    labelledText(flow,"Participation",[p.qabilaChatDays!==undefined?number(p.qabilaChatDays)+" active Qabila chat days":"",p.classEvents!==undefined?number(p.classEvents)+" confirmed class participation sessions":"",p.communityChatDays!==undefined?number(p.communityChatDays)+" active community chat days":"",p.otherRecorded].filter(Boolean).join(" • "),{labelWidth:96,size:9,gap:9});
  }
}

function roadmapCard(flow: PageFlow, label: string, term: string, next: string, currentLabel: string, gap = 9) {
  const columnW = (W-24-10)/2;
  const termLines = wrapText(present(term),columnW,8.6), nextLines = wrapText(present(next),columnW,8.6);
  const longest = Math.max(termLines.length,nextLines.length);
  const titleLines = wrapText(label.toUpperCase(),W-24,8.9,"bold");
  // Split deep paragraphs into standalone cards with repeated context.
  for (let off = 0; off < longest; off += 32) {
    const p = new Paint(), l = termLines.slice(off,off+32), r = nextLines.slice(off,off+32);
    const titles = off ? wrapText(label.toUpperCase()+" • CONTINUED",W-24,8.9,"bold") : titleLines;
    const extraTitle = (titles.length-1)*12;
    const height = Math.max(89,47 + Math.max(l.length,r.length)*11.7 + extraTitle);
    p.rect(M,0,W,height,palette.white,palette.border,7); p.rect(M,0,4,height,palette.yellow);
    p.lines(titles,M+12,16.9,8.9,"bold",palette.teal,12);
    p.text(currentLabel.toUpperCase(),M+12,33.5+extraTitle,7.5,"bold",palette.muted);
    p.text("NEXT SIX MONTHS",M+12+columnW+10,33.5+extraTitle,7.5,"bold",palette.muted);
    p.lines(l,M+12,46.6+extraTitle,8.6,"regular",palette.ink,11.7);
    p.lines(r,M+12+columnW+10,46.6+extraTitle,8.6,"regular",palette.ink,11.7);
    flow.add(p.block(height),off?9:gap);
  }
}

function roadmapPage(flow: PageFlow,data: StudentReportData) {
  flow.start("roadmap");
  flow.heading("What we covered & where we are heading","Class-level learning, not individual grades");
  const roadmaps = data.roadmaps.length ? data.roadmaps : [{department:"unrecorded",label:"Departmental learning",termOverview:"Not recorded",nextTermOverview:"Not recorded"}];
  roadmaps.forEach((section,i)=>roadmapCard(flow,section.label,present(section.termOverview),present(section.nextTermOverview),data.term.label,i?9:0));
  flow.heading("Community Building planner",data.plannerPeriod ?? "",10);
  const planner = data.communityPlanner ?? [];
  if (!planner.length) paragraph(flow,"No approved planner information available.",8.5);
  for (let i=0;i<planner.length;i+=3) {
    const cards=planner.slice(i,i+3), cw=(W-16)/3;
    const lines=cards.map(card=>wrapText(card.topic,cw-18,8.5,"bold"));
    const longest=Math.max(...lines.map(l=>l.length));
    for (let off=0;off<longest;off+=32) {
      const p=new Paint(), chunks=lines.map(l=>l.slice(off,off+32));
      const height=Math.max(50,22+Math.max(...chunks.map(l=>l.length))*11.4+5);
      cards.forEach((card,j)=>{const x=M+j*(cw+8);p.rect(x,0,cw,height,palette.cream,palette.border,6);p.text(card.month+(off?" • CONT.":""),x+9,14,8,"bold",palette.gold);p.lines(chunks[j],x+9,27.5,8.5,"bold",palette.ink,11.4);});
      flow.add(p.block(height),i||off?7:0);
    }
  }
  const pack=wrapText(data.reportPackNote ?? "The individual student report will be compiled with the approved class-specific reports and planners.",W-24,8.7);
  for (let off=0;off<pack.length;off+=32) {
    const p=new Paint(), lines=pack.slice(off,off+32), height=Math.max(64,34+lines.length*12);
    p.rect(M,0,W,height,palette.paleTeal,palette.border,7);
    p.text(off?"YOUR REPORT PACK • CONTINUED":"YOUR REPORT PACK",M+12,17.5,8.5,"bold",palette.teal);
    p.lines(lines,M+12,32.7,8.7,"regular",palette.ink,12);
    flow.add(p.block(height),off?7:14);
  }
  const p=new Paint();p.text("A note to our learner",M,11,11,"bold",palette.teal);flow.ensure(43);flow.add(p.block(15),11);
  paragraph(flow,data.closingNote ?? "Keep seeking beneficial knowledge and putting your learning into practice.",9.4,palette.ink,0);
}

function liveRoadmapPage(flow: PageFlow,data: StudentReportData) {
  const roadmaps = data.roadmaps.filter(r=>(!data.enrolledDepartments||data.enrolledDepartments.includes(r.department))&&(r.termOverview || r.nextTermOverview));
  const packLabels=data.includedPackLabels??[];
  const planner=data.communityPlanner??[];
  if(!roadmaps.length&&!packLabels.length&&!planner.length)return;
  // Major sections flow into the remaining space only with a generous gap
  // and at least one complete roadmap card.
  flow.liveSection("roadmap",215);
  const accents:Record<string,string>={arabic:palette.gold,seerah:palette.teal,"life-skills":"#527566"};
  const tight=flow.y>200&&!flow.comfortable;
  const size=flow.comfortable?10.1:tight?9.2:9.4, leading=flow.comfortable?14:tight?12.5:13;
  for(const item of roadmaps) {
    const columns=[{label:"THIS TERM",value:item.termOverview},{label:"NEXT TERM",value:item.nextTermOverview}].filter(c=>c.value);
    const cw=(W-24-(columns.length-1)*12)/columns.length;
    const lines=columns.map(c=>wrapText(c.value!,cw,size));
    const longest=Math.max(...lines.map(l=>l.length));
    const title=wrapText(item.label + (item.assignedClass ? " | "+item.assignedClass : ""),W-44,tight?10:10.5,"bold");
    for(let offset=0;offset<longest;offset+=26) {
      const chunks=lines.map(l=>l.slice(offset,offset+26));
      const top=(tight?12:17)+title.length*13;
      const height=top+(tight?13:18)+Math.max(...chunks.map(l=>l.length))*leading+(flow.comfortable?8:5);
      const p=new Paint(), accent=accents[item.department]??palette.teal;
      p.rect(M,0,W,height,palette.white,palette.border,6);
      p.rect(M,0,4,height,accent);
      p.icon(departmentIcon(item.department),M+12,tight?3:7,13,accent);
      p.lines(title,M+32,tight?13:17,tight?10:10.5,"bold",accent,13);
      if(columns.length===2)p.rect(M+12+cw+6,top-6,.6,height-top,palette.border);
      columns.forEach((col,j)=>{
        const x=M+12+j*(cw+12);
        if(col.label==="NEXT TERM")p.rect(x-4,top-7,cw+8,12,departmentStyle(item.department).background,undefined,3);
        p.text(col.label,x,top+2,8,"bold",col.label==="NEXT TERM"?accent:palette.muted);
        p.lines(chunks[j],x,top+(tight?13:17),size,"regular",palette.ink,leading);
      });
      flow.add(p.block(height),flow.comfortable?12:tight?9:10);
    }
  }
  if(packLabels.length) paragraph(flow,"Complete class learning reports and next-term planners are supplied as separate programme documents.",8.5,palette.teal,tight?5:9);
  if(planner.length) {
    const cw=(W-16)/3;
    const plannerSize=flow.comfortable?10.1:9.4, plannerLeading=flow.comfortable?14:13;
    const plannerLines=planner.slice(0,3).map(item=>wrapText(item.topic,cw-22,plannerSize));
    const firstHeight=Math.max(...plannerLines.map(l=>l.length*plannerLeading+42));
    const firstNote=planner.length<=3&&data.closingNote?wrapText(data.closingNote,W,9).length*12.3+12:0;
    flow.ensure(SUBSECTION_GAP+40+firstHeight+firstNote+5);
    flow.heading("Community Building | planned focus",data.plannerPeriod??"",8);
    for(let i=0;i<planner.length;i+=3) {
      const entries=planner.slice(i,i+3), lines=entries.map(item=>wrapText(item.topic,cw-22,plannerSize));
      const height=Math.max(...lines.map(l=>l.length*plannerLeading+42)), p=new Paint();
      entries.forEach((item,j)=>{const x=M+j*(cw+8);p.rect(x,0,cw,height,palette.cream,palette.border,5);p.rect(x+11,4,21,2,palette.gold,undefined,1);p.icon("calendar",x+11,8,12,palette.teal);p.text(item.month,x+29,17,8.7,"bold",palette.teal);p.lines(lines[j],x+11,34,plannerSize,"regular",palette.ink,plannerLeading);});
      const last=i+3>=planner.length, note=last&&data.closingNote?wrapText(data.closingNote,W,9):[];
      if(note.length)p.lines(note,M,height+15,9,"regular",palette.teal,12.3);
      flow.add(p.block(height+(note.length?note.length*12.3+12:0)),5);
    }
  } else if(data.closingNote) {
    const lines=wrapText(data.closingNote,W,9);
    if(BOTTOM-flow.y>=lines.length*12.3+10)paragraph(flow,data.closingNote,9,palette.teal,8);
    else paragraph(flow,data.closingNote,9,palette.teal,4);
  }
}

export function layoutStudentReport(data: StudentReportData, appendedPageCount = 0): ReportPage[] {
  const build=(academic:boolean,community:boolean,roadmap:boolean)=>{
    const flow = new PageFlow(data,academic);
    academicPage(flow,data);
    if(data.mode==="student") {
      flow.comfortable=community;
      liveCommunityPage(flow,data);
      flow.comfortable=roadmap;
      liveRoadmapPage(flow,data);
    } else {
      communityPage(flow,data);
      roadmapPage(flow,data);
    }
    return flow.finish(appendedPageCount);
  };
  if(data.mode!=="student")return build(false,false,false);
  // Prefer generous spacing independently in each section. A long academic
  // review should not force the otherwise spacious community or roadmap
  // section into the densest style. Never drop words to meet a page target.
  const variants:[boolean,boolean,boolean][]=[
    [true,true,true],[false,true,true],[true,true,false],[true,false,true],
    [false,true,false],[false,false,true],[true,false,false],[false,false,false],
  ];
  const options=variants.map(variant=>({variant,pages:build(...variant)}));
  const limit=Math.max(3,Math.min(...options.map(option=>option.pages.length)));
  // Among layouts within the page budget, favour good body coverage on
  // each sheet and ample font sizes. Never shrink a whole section merely
  // to shave a few points from its total height.
  const cost=(option:typeof options[number])=>{
    const blanks=option.pages.map(page=>BOTTOM-Math.max(149,...page.commands.filter(c=>c.y>=149&&c.y<786).map(c=>c.type==="rect"||c.type==="logo"||c.type==="icon"?c.y+c.height:c.y)));
    return blanks.reduce((sum,blank,i)=>sum+blank*blank*(i===blanks.length-1?.45:1),0)
      +option.variant.filter(v=>!v).length*4500;
  };
  return options.filter(option=>option.pages.length<=limit).sort((a,b)=>a.pages.length-b.pages.length||cost(a)-cost(b))[0].pages;
}
