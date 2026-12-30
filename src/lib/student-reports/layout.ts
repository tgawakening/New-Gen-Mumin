import { fontFor, printableText, textMetrics, type ReportFont } from "./report-text";
import { recordedRatio, supportedHomeworkPercentage, validPercentage, type DepartmentAssessment, type StudentReportData, type TeacherEvaluation, type Recognition, type PrayerRecord } from "./model";

export const A4 = { width: 595.276, height: 841.89 };
const M = 35, W = A4.width - M * 2, RIGHT = M + W, BOTTOM = 789;
// Hard minimums for every live report, independent of the density variant.
const SECTION_GAP = 28, SUBSECTION_GAP = 14;
// The section eyebrow, display title and icon occupy separate vertical bands.
// Keep one measured header height for both pagination and painting.
const SECTION_KICKER_BASELINE = 17, SECTION_TITLE_BASELINE = 43, SECTION_HEADING_HEIGHT = 64;
export const palette = {
  ink: "#223840", muted: "#62747a", teal: "#214b4b", white: "#ffffff",
  cream: "#fff9e8", offWhite: "#f7f7f2", paleTeal: "#eaf1ed", border: "#dce2dd",
  yellow: "#f5d878", gold: "#bb8d2a", track: "#e9e6d8",
  contribution: ["#b18434", "#37645f", "#88aca5", "#d7b56c", "#6b8675", "#536d7d", "#94886d", "#3e827d"],
};
export type Font = ReportFont;
export type ReportIcon = "book" | "history" | "compass" | "chart" | "review" | "people" | "award" | "calendar" | "sun" | "clock" | "checklist" | "route" | "person" | "heart" | "growth" | "info";
export type DrawCommand =
  | { type: "text"; x: number; y: number; text: string; size: number; font: Font; color: string }
  | { type: "rect"; x: number; y: number; width: number; height: number; fill: string; stroke?: string; radius?: number }
  | { type: "line"; x: number; y: number; width: number; color: string }
  | { type: "avatar"; kind: "boy" | "girl"; x: number; y: number; width: number; height: number }
  | { type: "logo"; x: number; y: number; width: number; height: number }
  | { type: "icon"; name: ReportIcon; x: number; y: number; width: number; height: number; color: string };
export type ReportSection = "academic" | "community" | "roadmap" | "feedback";
export type ReportPage = { section: ReportSection; sectionStarts: ReportSection[]; commands: DrawCommand[]; height?: number };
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
  feedback: { kicker: "PERSONAL FEEDBACK", title: "Teacher feedback & next steps", subtitle: "Individual observations and recommendations for the next term." },
};

class PageFlow {
  pages: ReportPage[] = [];
  y = 160;
  section: ReportPage["section"] = "academic";
  readonly data: StudentReportData;
  private pendingSection?: "community" | "roadmap";
  constructor(data: StudentReportData, public comfortable = false, public adaptive = false, public compactRemarks = false, public freshRoadmap = false, public achievementCard = false, public pageHeight = A4.height) { this.data = data; }
  get bottom() { return BOTTOM + this.pageHeight - A4.height; }

  start(section: ReportPage["section"], continued = false, shortHeader = false) {
    this.section = section;
    if (this.achievementCard) { this.startCard(section, continued); return; }
    const p = new Paint(), h = headings[section];
    p.rect(0, 0, A4.width, 7, this.data.mode === "student" ? ({ academic: palette.yellow, community: "#81a59a", roadmap: palette.teal, feedback: palette.teal })[section] : palette.yellow);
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
    if (this.data.mode === "student") {
      const lines = wrapText(this.data.student.name, 220, 7.5, "bold");
      // Identify the learner on continuation pages as well as the first page.
      p.lines(lines.slice(0, 2), 122, 59, 7.5, "bold", palette.teal, 9);
    }
    p.line(M, 72, W);
    const kicker=h.kicker+(continued?" • CONTINUED":"");
    p.text(kicker, M, 91, 8, "bold", palette.gold);
    if(this.data.mode==="student")p.icon(section==="academic"?"book":section==="community"?"people":"route",M+measureText(kicker,8,"bold")+8,82,11,palette.gold);
    const compact = this.data.mode === "student" && (!this.comfortable || continued || shortHeader);
    p.text(h.title, M, compact ? 115 : 124, continued ? 21 : 25, "display");
    if ((continued || shortHeader) && this.data.mode==="student") {
      this.y=135;
      this.pages.push({section,sectionStarts:[section],commands:p.commands,height:this.pageHeight});
      return;
    }
    const subtitle = h.subtitle + (section === "academic" && this.data.mode === "demonstration" ? " | Illustrative data only" : "");
    const sublines = wrapText(subtitle, W, 9.2);
    p.lines(sublines, M, compact ? 135 : 146.2, 9.2, "regular", palette.muted, 12.5);
    this.y = (compact ? 154 : this.data.mode === "student" ? 166 : 160) + (sublines.length - 1) * 12.5;
    this.pages.push({ section, sectionStarts: [section], commands: p.commands });
  }

  private startCard(section: ReportSection, continued: boolean) {
    const p = new Paint(), feedback = section === "feedback";
    p.rect(19,19,A4.width-38,this.pageHeight-38,palette.white,"#c7b47b",4);
    p.rect(19,19,A4.width-38,4,palette.teal);
    p.logo();
    p.text("GEN-MU’MIN",123,39,13,"bold",palette.teal);
    p.text("THE GLOBAL AWAKENING",123,51,7.2,"regular",palette.muted);
    const label=this.data.mode==="demonstration"?"DESIGN PREVIEW · FICTIONAL DATA":this.data.draft?"ADMIN DRAFT · NOT FOR DISTRIBUTION":"PRIVATE STUDENT RECORD";
    p.text(label,RIGHT,36,7.2,"bold",palette.muted,"right");
    const period=wrapText(this.data.term.reportingPeriod,185,8.4);
    p.lines(period,RIGHT-Math.max(...period.map(line=>measureText(line,8.4))),48,8.4,"regular",palette.teal,10.5);
    p.line(M,70,W,"#d4c493");
    p.text(feedback?"PERSONAL FEEDBACK":continued?"INDIVIDUAL PROGRESS · CONTINUED":"SIX-MONTH STUDENT REPORT",M,86,8,"bold",palette.gold);
    const title=feedback?(continued?"Teacher feedback · continued":"Teacher feedback & next steps"):(continued?"Progress & achievements · continued":"Progress & achievements");
    p.text(title,M,111,23,"display",palette.teal);
    this.y=123;
    if(continued||feedback){
      const name=wrapText(this.data.student.name,W,10,"bold");
      p.lines(name,M,127,10,"bold",palette.ink,12);
      this.y=134+name.length*12;
    }
    this.pages.push({section,sectionStarts:[section],commands:p.commands,height:this.pageHeight});
  }

  ensure(height: number) {
    if (height > this.bottom - (this.achievementCard ? 123 : 160)) throw new Error("Report block is too large; split it before layout.");
    // Wait for the first real content block before deciding whether a major
    // section fits. A fixed estimate can leave a third of a page empty, or
    // strand a section heading on the preceding sheet.
    if (this.pendingSection) {
      const section=this.pendingSection;
      this.pendingSection=undefined;
      const inlineHeaderHeight=SECTION_GAP+SECTION_HEADING_HEIGHT;
      if (this.y+inlineHeaderHeight+height>this.bottom) {
        // A tall first block needs the compact page header rather than a
        // header-only page followed by an overflow.
        this.start(section,false,height>this.bottom-180);
        return true;
      }
      this.inlineSection(section);
    }
    if (this.y + height <= this.bottom) return false;
    this.start(this.section, true);
    return true;
  }

  add(block: Block, gap = 0) {
    const moved = this.ensure(block.height + gap);
    if (!moved) this.y += gap;
    if (this.y + block.height > this.bottom + .01) throw new Error("Report content exceeds the printable area.");
    const y = this.y;
    this.pages.at(-1)!.commands.push(...block.commands.map(command => ({ ...command, y: command.y + y })));
    this.y += block.height;
  }

  heading(title: string, note = "", gap = 0) {
    const live=this.data.mode==="student", roomy=live&&this.comfortable;
    const spacing=this.achievementCard?Math.max(5,Math.min(gap,9)):live?Math.max(gap,SUBSECTION_GAP):gap;
    const p = new Paint(), titleSize=roomy?12:11, noteSize=roomy?8:7.6;
    const noteWidth=note?Math.min(190,measureText(note,noteSize)+2):0;
    const titleX=live?32:11;
    const titleWidth=W-titleX-noteWidth-(note?16:0);
    const titleLines=wrapText(title,titleWidth,titleSize,"bold");
    const noteLines=note?wrapText(note,noteWidth,noteSize):[];
    const titleLeading=titleSize+3, noteLeading=noteSize+3;
    const firstBaseline=roomy?14:12;
    const ruleY=Math.max(roomy?24:21,firstBaseline+(titleLines.length-1)*titleLeading+9,firstBaseline+(noteLines.length-1)*noteLeading+7);
    const height=ruleY+(this.achievementCard?5:live?11:roomy?10:9);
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
    if(section==="roadmap"&&this.freshRoadmap) {
      this.start(section);
      return;
    }
    if(this.adaptive) {
      this.pendingSection=section;
      return;
    }
    const required=Math.max(minSpace,SECTION_GAP+SECTION_HEADING_HEIGHT+100);
    if (this.bottom-this.y<required) { this.start(section); return; }
    this.inlineSection(section);
  }

  private inlineSection(section: "community"|"roadmap") {
    const titleSize=21, titleBaseline=SECTION_TITLE_BASELINE;
    this.section=section;
    const p=new Paint(),h=headings[section];
    p.line(M,0,W);
    p.text(h.kicker,M,SECTION_KICKER_BASELINE,8,"bold",palette.gold);
    p.icon(section==="community"?"people":"route",M,titleBaseline-18,18,palette.teal);
    p.text(h.title,M+27,titleBaseline,titleSize,"display",palette.teal);
    this.add(p.block(SECTION_HEADING_HEIGHT),SECTION_GAP);
    const page=this.pages.at(-1)!;
    if(!page.sectionStarts.includes(section))page.sectionStarts.push(section);
  }

  finish(appendedPageCount = 0) {
    const count = this.pages.length + appendedPageCount;
    this.pages.forEach((page, index) => {
      const p = new Paint();
      const shift=this.pageHeight-A4.height;
      p.line(M, 799+shift, W);
      p.text(this.data.mode === "demonstration" ? "PRIVATE STUDENT RECORD  •  DESIGN DEMONSTRATION" : (this.data.draft ? "ADMIN DRAFT • NOT FOR DISTRIBUTION" : "PRIVATE STUDENT RECORD"), M, 814+shift, 7, "regular", palette.muted);
      p.text(`${index + 1} / ${count}`, RIGHT, 815+shift, 8, "bold", palette.ink, "right");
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

/** A single aligned identity panel, with the assigned class integrated into
 * the learner column. Dates wrap at the actual start/end boundary. */
function liveIdentity(flow: PageFlow, data: StudentReportData) {
  const p=new Paint(), pad=12, left=W*.52, right=W-left;
  const avatar=data.student.avatar, mascotWidth=avatar?37:0, nameX=M+pad+mascotWidth;
  const nameWidth=M+left-pad-nameX;
  const name=wrapText(data.student.name,nameWidth,13.5,"bold");
  const classLabel=data.student.assignedArabicClass&&(!data.enrolledDepartments||data.enrolledDepartments.includes("arabic"))?data.student.assignedArabicClass:undefined;
  const classLines=classLabel?wrapText(classLabel,nameWidth,8.6):[];
  const period=wrapText(data.term.reportingPeriod.replace(/\s+to\s+/i," to "),right-2*pad-17,8.8);
  const departmentNames:Record<string,string>={arabic:"Arabic & Tajweed",seerah:"Seerah & Tarbiyah","life-skills":"Leadership & Life Skills"};
  const names=data.enrolledDepartments ? data.enrolledDepartments.map(department=>({department,label:departmentNames[department]??data.roadmaps.find(r=>r.department===department)?.label??department})) : data.roadmaps;
  const programmes=names.map(r=>({r,lines:wrapText(r.label,right-2*pad-21,9.2,"bold")}));
  const leftHeight=30+name.length*16+(classLines.length?12+classLines.length*11:0);
  const rightHeight=40+programmes.reduce((sum,v)=>sum+v.lines.length*11+6,0)+period.length*11;
  const height=Math.max(88,leftHeight+8,rightHeight+8);
  // Names and programme information have independently measured columns.
  p.rect(M,0,W,height,palette.cream,palette.border,6);
  p.rect(M,0,3,height,palette.gold);
  p.rect(M+left,10,.65,height-20,palette.border);
  if(avatar)p.commands.push({type:"avatar",kind:avatar,x:M+8,y:20,width:33,height:49.5});
  else {p.icon("person",M+pad,9,11,palette.teal);}
  p.text("STUDENT",avatar?nameX:M+pad+16,18,7.8,"bold",palette.muted);
  p.lines(name,nameX,34,13.5,"bold",palette.ink,16);
  let y=34+name.length*16;
  if(classLines.length){
    p.text("ARABIC CLASS",nameX,y,7.6,"bold",palette.muted);
    p.lines(classLines,nameX,y+12,8.6,"regular",palette.teal,11);
  }
  const rx=M+left+pad;
  p.text("PROGRAMMES",rx,18,7.8,"bold",palette.muted);
  y=24;
  for(const {r,lines} of programmes){
    const style=departmentStyle(r.department);
    p.icon(departmentIcon(r.department),rx,y,12,style.accent);
    p.lines(lines,rx+17,y+10,9.2,"bold",palette.ink,11);
    y+=lines.length*11+6;
  }
  p.icon("calendar",rx,y,11,palette.teal);
  p.text("REPORTING PERIOD",rx+17,y+8,7.4,"bold",palette.muted);
  p.lines(period,rx+17,y+19,8.8,"regular",palette.ink,11);
  flow.add(p.block(height));
}
function liveMissingAssessment(flow:PageFlow) {
  const p=new Paint();
  p.rect(M,0,W,35,palette.offWhite,palette.border,5);
  p.icon("info",M+11,10,14,palette.muted);
  p.text("Academic assessment",M+32,14,9.3,"bold",palette.teal);
  p.text("No verified academic assessment recorded for this term.",M+32,27,8.6,"regular",palette.muted);
  flow.add(p.block(35),12);
}

function academicPage(flow: PageFlow, data: StudentReportData) {
  flow.start("academic");
  if(data.mode==="student")liveIdentity(flow,data);
  else {
  const fields = [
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

  }
  // Preparation checks belong to the authenticated admin page, never the report.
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
    if (!assessments.length) liveMissingAssessment(flow);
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

// Match only the approved questionnaire wording. Unknown legacy text stays
// neutral and unchanged. These colours categorise observations, not grades.
const observationStyles = {
  strong:{label:"Strong observation",ink:"#245347",fill:"#e8f3ec"},
  positive:{label:"Positive",ink:"#31586d",fill:"#eaf2f6"},
  developing:{label:"Developing",ink:"#76571d",fill:"#fbf1d9"},
  support:{label:"Support needed",ink:"#804d47",fill:"#f7e9e5"},
  neutral:{label:"Not observed / N/A",ink:"#555f64",fill:"#f1f2f1"},
};
const observationLevels:Record<string,keyof typeof observationStyles>={
  "Consistently demonstrated":"strong","Excellent progress":"strong","Proactive and supportive":"strong","Excellent quality and effort":"strong",
  "Usually demonstrated":"positive","Good progress":"positive","Actively participates":"positive","Good quality and effort":"positive",
  "Still developing":"developing","Gradual progress":"developing","Participates occasionally":"developing","Satisfactory":"developing",
  "Requires further guidance":"support","Requires further support":"support","Requires encouragement":"support","Requires improvement":"support",
  "Insufficient observation":"neutral","Insufficient observation / Not applicable":"neutral","Insufficient records / Not applicable":"neutral",
};
const observationStyle=(value:string)=>observationStyles[observationLevels[value.trim()]??"neutral"];
type EvaluationRow={label:string;icon:ReportIcon;values:string[];percentage?:boolean};

function liveEvaluationMatrix(flow:PageFlow,entries:TeacherEvaluation[],rows:EvaluationRow[],continued:boolean) {
  if(!rows.length)return;
  const left=116, cw=(W-left)/entries.length, pad=7;
  const size=flow.achievementCard?8.8:flow.comfortable?9.2:9, leading=flow.achievementCard?11.8:flow.comfortable?12.5:12;
  const deptLines=entries.map(e=>wrapText(e.departmentLabel,cw-2*pad-16,8.7,"bold"));
  const teacherLines=entries.map(e=>e.teacherName?wrapText(e.teacherName,cw-2*pad,8.1):[]);
  const headHeight=Math.max(37,...deptLines.map((lines,i)=>11+lines.length*11+teacherLines[i].length*10.5+8));
  const hp=new Paint();
  hp.rect(M,0,left,headHeight,palette.teal);
  hp.text("ASSESSMENT AREA",M+pad,20,8,"bold",palette.white);
  entries.forEach((e,i)=>{
    const x=M+left+i*cw,style=departmentStyle(e.department);
    hp.rect(x,0,cw,headHeight,style.background,palette.border);
    hp.rect(x,0,cw,3,style.accent);
    hp.icon(departmentIcon(e.department),x+pad,8,12,style.accent);
    hp.lines(deptLines[i],x+pad+16,17,8.7,"bold",palette.ink,11);
    hp.lines(teacherLines[i],x+pad,17+deptLines[i].length*11,8.1,"regular",palette.muted,10.5);
  });
  const header=hp.block(headHeight);
  const rowBlocks:Block[]=[];
  for(const row of rows){
    const labels=wrapText(row.label,left-2*pad-17,9,"bold");
    const values=row.values.map(v=>wrapText(v||"Not provided",cw-2*pad-5,size,row.percentage?"bold":"regular"));
    const longest=Math.max(labels.length,...values.map(v=>v.length));
    for(let off=0;off<longest;off+=24){
      const lc=labels.slice(off,off+24), chunks=values.map(v=>v.slice(off,off+24));
      const count=Math.max(lc.length,...chunks.map(v=>v.length));
      // Consistent baseline and vertically centred labels within each row.
      const height=Math.max(flow.achievementCard?26:flow.comfortable?32:25,count*leading+(flow.achievementCard?10:flow.comfortable?12:6));
      const p=new Paint();
      p.rect(M,0,left,height,palette.offWhite,palette.border);
      const ly=flow.achievementCard?(height-(lc.length-1)*leading)/2+3:(height-lc.length*leading)/2+9.1;
      if(!off)p.icon(row.icon,M+pad,ly-10,12,palette.teal);
      p.lines(lc,M+pad+17,ly,9,"bold",palette.ink,leading);
      chunks.forEach((lines,i)=>{
        const x=M+left+i*cw,v=row.values[i],style=row.percentage?observationStyles.neutral:observationStyle(v);
        p.rect(x,0,cw,height,palette.white,palette.border);
        p.rect(x+3,3,cw-6,height-6,style.fill,undefined,3);
        if(!row.percentage)p.rect(x+3,5,2,height-10,style.ink,undefined,1);
        p.lines(lines,x+pad+2,flow.achievementCard?(height-(lines.length-1)*leading)/2+3:(height-lines.length*leading)/2+9.1,size,row.percentage?"bold":"regular",style.ink,leading);
      });
      rowBlocks.push(p.block(height));
    }
  }
  const lp=new Paint();
  const styles=Object.values(observationStyles);
  // Compact legend, whose words preserve meaning in greyscale.
  const legendWidth=W/styles.length;
  styles.forEach((style,i)=>{
    const x=M+i*legendWidth;
    lp.rect(x,3,7,7,style.ink,undefined,1.5);
    lp.text(style.label,x+11,10,7.4,"regular",palette.ink);
  });
  const legend=lp.block(16);
  flow.ensure(SUBSECTION_GAP+35+legend.height+4+header.height+rowBlocks[0].height);
  flow.heading(continued?"Teacher evaluations (continued)":"Teacher evaluations","Colours show observations, not grades",10);
  flow.add(legend);
  flow.add(header,4);
  for(const row of rowBlocks){
    if(flow.y+row.height>flow.bottom){
      flow.start("academic",true);
      flow.heading("Teacher evaluations (continued)","Colours show observations, not grades",0);
      flow.add(legend);flow.add(header,4);
    }
    flow.add(row);
  }
}

function remarkBlock(e:TeacherEvaluation,size:number,leading:number,pad:number,lines?:string[],continued=false):Block {
  const style=departmentStyle(e.department), titleSize=10;
  const title=wrapText(e.departmentLabel+(e.teacherName?" | "+e.teacherName:"")+(continued?" | Continued":""),W-2*pad-22,titleSize,"bold");
  const content=lines??wrapText(e.remarks!.replace(/\n[ \t]*\n+/g,"\n"),W-2*pad-2,size);
  const top=23+title.length*12, height=top+content.length*leading+6;
  const p=new Paint();
  p.rect(M,0,W,height,style.background,palette.border,5);
  p.rect(M,0,3,height,style.accent);
  p.icon(departmentIcon(e.department),M+pad,7,13,style.accent);
  p.lines(title,M+pad+20,17,titleSize,"bold",style.accent,12);
  p.lines(content,M+pad,top-1,size,"regular",palette.ink,leading);
  return p.block(height);
}

/** Select a comfortable complete card first. Slight typography adjustments are
 * preferable to a split; otherwise move the full card to a fresh A4 page. */
function liveRemarks(flow:PageFlow,evaluations:TeacherEvaluation[]) {
  const remarks=evaluations.filter(e=>e.remarks?.trim());
  if(!remarks.length)return;
  const gap=13, headingSpace=50, maxCard=BOTTOM-135-headingSpace-3;
  const variants=(e:TeacherEvaluation)=>{
    const standard=remarkBlock(e,flow.comfortable?10:9.6,flow.comfortable?13.6:13,14);
    const compact=remarkBlock(e,9.3,12.5,13);
    const tight=remarkBlock(e,9,12,13);
    // One additional layout candidate measures all reviews at a consistent
    // readable size, instead of shrinking only the last review after a break.
    return flow.compactRemarks?(flow.comfortable?[compact,tight]:[tight]):[standard,compact,tight];
  };
  if(!flow.comfortable && remarks.length>1 && remarks.length<=3 && remarks.every(e=>e.remarks!.length<=220)){
    const w=(W-(remarks.length-1)*10)/remarks.length,pad=10,size=9,leading=12;
    const items=remarks.map(e=>({e,title:wrapText(e.departmentLabel+(e.teacherName?" | "+e.teacherName:""),w-2*pad-15,8.8,"bold"),lines:wrapText(e.remarks!,w-2*pad,size)}));
    const height=Math.max(...items.map(v=>28+v.title.length*11+v.lines.length*leading));
    if(height+headingSpace<=BOTTOM-flow.y){
      flow.heading("Teacher remarks & next steps","",8);
      const p=new Paint();
      items.forEach(({e,title,lines},i)=>{
        const x=M+i*(w+10),style=departmentStyle(e.department);
        p.rect(x,0,w,height,style.background,palette.border,5);
        p.rect(x,0,3,height,style.accent);
        p.icon(departmentIcon(e.department),x+pad,8,11,style.accent);
        p.lines(title,x+pad+15,17,8.8,"bold",style.accent,11);
        p.lines(lines,x+pad,24+title.length*11,size,"regular",palette.ink,leading);
      });
      flow.add(p.block(height));return;
    }
  }
  // Keep the first heading and first complete review together, where possible.
  const first=variants(remarks[0]);
  if((first.some(b=>b.height<=maxCard)&&!first.some(b=>b.height+headingSpace<=BOTTOM-flow.y))||BOTTOM-flow.y<headingSpace+100)flow.start("academic",true);
  flow.heading("Teacher remarks & next steps","",8);
  for(const [idx,e] of remarks.entries()){
    const blocks=variants(e);let spacing=idx?gap:0;
    let chosen=blocks.find(b=>b.height+spacing<=BOTTOM-flow.y);
    if(!chosen&&blocks.some(b=>b.height<=maxCard)){
      flow.start("academic",true);
      // New page: place the original review intact instead of cutting a sentence.
      flow.heading("Teacher remarks & next steps (continued)","",0);
      spacing=0;chosen=blocks.find(b=>b.height<=BOTTOM-flow.y);
    }
    if(chosen){flow.add(chosen,spacing);continue;}
    // Only unusually formatted text exceeding an entire A4 continuation page
    // is split. Prefer complete paragraphs and repeat the department/teacher.
    const size=9,leading=12,pad=13;
    const paragraphs=e.remarks!.replace(/\n[ \t]*\n+/g,"\n").split("\n").map(para=>wrapText(para,W-2*pad-2,size));
    const lines=paragraphs.flat(),ends=new Set<number>();let total=0;
    for(const para of paragraphs){total+=para.length;ends.add(total);}
    if(BOTTOM-flow.y<150){flow.start("academic",true);flow.heading("Teacher remarks & next steps (continued)","",0);}
    let off=0;
    while(off<lines.length){
      let n=Math.min(lines.length-off,Math.max(1,Math.floor((BOTTOM-flow.y-55)/leading)));
      // Work from the end of the available range to a full paragraph boundary.
      for(let k=n;k>=Math.ceil(n*.65);k--)if(ends.has(off+k)){n=k;break;}
      while(n>1&&remarkBlock(e,size,leading,pad,lines.slice(off,off+n),off>0).height>BOTTOM-flow.y)n--;
      const block=remarkBlock(e,size,leading,pad,lines.slice(off,off+n),off>0);
      flow.add(block);off+=n;
      if(off<lines.length){flow.start("academic",true);flow.heading("Teacher remarks & next steps (continued)","",0);}
    }
  }
}

/** Live report: show supported teacher observations and preserve remarks. */
function liveTeacherReviews(flow: PageFlow, data: StudentReportData) {
  const evaluations = data.evaluations.filter(e => !data.enrolledDepartments || data.enrolledDepartments.includes(e.department));
  if (evaluations.length) {
    for (let i = 0; i < evaluations.length; i += 3) {
      const entries = evaluations.slice(i, i + 3);
      const rows:EvaluationRow[]=[
        {label:"Character & Adab",icon:"heart",values:entries.map(e=>e.character??"")},
        {label:"Personal Development",icon:"growth",values:entries.map(e=>e.development??"")},
        {label:"Qabila & Community",icon:"people",values:entries.map(e=>e.community??"")},
        {label:"Homework Assessment",icon:"checklist",values:entries.map(e=>e.homework??"")},
        {label:"Homework %",icon:"chart",percentage:true,values:entries.map(e=>supportedHomeworkPercentage(e)===undefined?"":homeworkText(e))},
      ];
      liveEvaluationMatrix(flow,entries,rows.filter(r=>r.values.some(Boolean)),i>0);
    }
    liveRemarks(flow,evaluations);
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
    p.text(data.mode === "demonstration" ? "ROLE DURING TERM (DEMO)" : "CURRENT RECORDED ROLE", RIGHT-12, 19, 8, "bold", palette.muted, "right");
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

type TrackerPanel={
  title:string;icon:"sun"|"clock";days?:number;points?:number;
  markedComplete?:number;recordedOpportunities?:number;
  submissionCredit?:number;taskCredit?:number;prayers?:PrayerRecord[];
};
/** Plain-language activity logs. Counts describe submitted entries only;
 * portal reward points never imply a prayer grade or a comparison of faith. */
function liveTrackerPanels(flow:PageFlow,trackers:TrackerPanel[]) {
  if(!trackers.length)return;
  const gap=12,cw=(W-gap*(trackers.length-1))/trackers.length,pad=12,inner=cw-2*pad;
  const panels=trackers.map(t=>{
    const p=new Paint(), accent=t.icon==="sun"?"#8b6828":palette.teal;
    p.icon(t.icon,pad,9,16,accent);
    p.text(t.title,pad+23,21,11,"bold",palette.teal);
    const metrics=[{label:"Days logged",value:t.days},{label:"Qabila reward points",value:t.points}].filter(m=>m.value!==undefined);
    let y=33;
    if(metrics.length){
      const colW=inner/metrics.length;
      const labelLines=metrics.map(m=>wrapText(m.label,colW-8,8.4));
      metrics.forEach((m,i)=>{
        const x=pad+i*colW;
        if(i)p.rect(x-5,30,.6,32,palette.border);
        const value=number(m.value);
        let vs=20;while(measureText(value,vs,"bold")>colW-6&&vs>10)vs-=.5;
        p.text(value,x,45,vs,"bold",palette.ink);
        p.lines(labelLines[i],x,56,8.4,"regular",palette.muted,10);
      });
      y=56+(Math.max(...labelLines.map(l=>l.length))-1)*10+7;
      p.line(pad,y,inner);
      y+=7;
    }
    const ratio=recordedRatio(t.markedComplete,t.recordedOpportunities);
    if(ratio){
      const label=t.icon==="clock"?"Prayers marked complete":"Tasks marked complete";
      p.text(label,pad,y+7.7,8.4,"regular",palette.muted);
      y+=11;
      const result=number(ratio.numerator)+" of "+number(ratio.denominator)+" recorded entries";
      const lines=wrapText(result,inner,9.8,"bold");
      p.lines(lines,pad,y+9,9.8,"bold",palette.ink,12);
      y+=lines.length*12+4;
    }
    if(t.submissionCredit!==undefined||t.taskCredit!==undefined){
      p.text("Reward points breakdown",pad,y+8,8.5,"bold",accent);y+=14;
      for(const [label,value] of [["Daily log submissions",t.submissionCredit],["Logged Sunnah tasks",t.taskCredit]] as const){
        if(value===undefined)continue;
        const valueText=number(value), maxWidth=inner-measureText(valueText,9.1,"bold")-12;
        const lines=wrapText(label,maxWidth,9.1);
        p.lines(lines,pad,y+9,9.1,"regular",palette.ink,12);
        p.text(valueText,cw-pad,y+9,9.1,"bold",palette.ink,"right");
        y+=Math.max(15,lines.length*12+3);
      }
    }
    if(t.prayers?.length){
      p.text("Per prayer: marked complete / logged",pad,y+8,8.1,"regular",palette.muted);
      y+=14;
      const gridGap=3,tileW=(inner-4*gridGap)/5;
      for(let i=0;i<t.prayers.length;i+=5){
        const group=t.prayers.slice(i,i+5);
        const tiles=group.map(prayer=>({label:wrapText(prayer.prayer,tileW-4,8.1),value:wrapText(number(prayer.markedComplete)+"/"+number(prayer.recorded),tileW-4,9,"bold")}));
        const h=8+Math.max(...tiles.map(tile=>tile.label.length*10+tile.value.length*11));
        tiles.forEach((tile,j)=>{
          const x=pad+j*(tileW+gridGap),center=x+tileW/2;
          p.rect(x,y,tileW,h,palette.white,palette.border,3);
          tile.label.forEach((line,l)=>p.text(line,center,y+11+l*10,8.1,"regular",palette.muted,"center"));
          tile.value.forEach((line,l)=>p.text(line,center,y+11+tile.label.length*10+l*11,9,"bold",palette.ink,"center"));
        });
        y+=h+3;
      }
    }
    return {commands:p.commands,height:y+4,fill:t.icon==="sun"?palette.cream:palette.paleTeal};
  });
  const height=Math.max(...panels.map(p=>p.height),68),p=new Paint();
  panels.forEach((panel,i)=>{
    const x=M+i*(cw+gap);
    p.rect(x,0,cw,height,panel.fill,palette.border,6);
    p.commands.push(...panel.commands.map(c=>({...c,x:c.x+x})));
  });
  // Both cards and their explanatory note remain grouped on one sheet.
  const note="Self/family-reported. Portal rewards are not worship grades. Missing entries do not mean a missed prayer or lack of effort.";
  const noteHeight=wrapText(note,W,8.2).length*8.2*1.36+10;
  flow.ensure(SUBSECTION_GAP+(flow.comfortable?35:32)+height+noteHeight);
  flow.heading("Habit tracker records","Submitted entries only",12);
  flow.add(p.block(height));
  paragraph(flow,note,8.2,palette.muted,8);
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
  if(!flow.adaptive && flow.pages.length===1 && (flow.y>420 || BOTTOM-flow.y<350)) flow.start("community");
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
    const panels:TrackerPanel[]=[];
    if(hasS)panels.push({title:"Sunnah tracker",icon:"sun",days:s!.recordedDays,points:s!.recordedPoints,markedComplete:s!.markedComplete,recordedOpportunities:s!.recordedOpportunities,submissionCredit:s!.submissionCredit,taskCredit:s!.taskCredit});
    if(hasF)panels.push({title:"Fardh tracker",icon:"clock",days:f!.recordedDays,points:f!.recordedPoints,markedComplete:f!.markedComplete,recordedOpportunities:f!.recordedOpportunities,prayers:f!.prayers});
    liveTrackerPanels(flow,panels);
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
  const tight=(flow.adaptive||flow.y>200)&&!flow.comfortable;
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

export function legacyStudentReportLayout(data: StudentReportData, appendedPageCount = 0): ReportPage[] {
  const build=(academic:boolean,community:boolean,roadmap:boolean,adaptive=false,compactRemarks=false,freshRoadmap=false)=>{
    const flow = new PageFlow(data,academic,adaptive,compactRemarks,freshRoadmap);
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
  const options=variants.flatMap(variant=>[
    {variant,adaptive:false,compactRemarks:false,pages:build(...variant)},
    {variant,adaptive:true,compactRemarks:false,pages:build(...variant,true)},
    {variant,adaptive:true,compactRemarks:true,pages:build(...variant,true,true)},
    {variant,adaptive:true,compactRemarks:false,pages:build(...variant,true,false,true)},
  ]);
  const limit=Math.max(3,Math.min(...options.map(option=>option.pages.length)));
  // Among layouts within the page budget, favour good body coverage on
  // each sheet and ample font sizes. Never shrink a whole section merely
  // to shave a few points from its total height.
  const cost=(option:typeof options[number])=>{
    const blanks=option.pages.map(page=>BOTTOM-Math.max(149,...page.commands.filter(c=>c.y>=149&&c.y<786).map(c=>c.type==="rect"||c.type==="logo"||c.type==="icon"||c.type==="avatar"?c.y+c.height:c.y)));
    return blanks.reduce((sum,blank,i)=>sum+blank*blank*(i===blanks.length-1 && blank<160?.65:1),0)
      +option.variant.filter(v=>!v).length*4500
      +(option.compactRemarks?2400:0)
      +option.pages.filter(page=>page.sectionStarts.length>1&&page.commands.some(c=>c.type==="text"&&c.y>140&&c.y<230&&(c.text===headings.roadmap.kicker||c.text===headings.community.kicker))).length*40000;
  };
  return options.filter(option=>option.pages.length<=limit).sort((a,b)=>a.pages.length-b.pages.length||cost(a)-cost(b))[0].pages;
}


// A single A4 sheet, printed front and back, is the normal report. Departmental
// reports and planners remain separate full documents. The existing font
// metrics, drawing commands and PDF renderer are shared by every export.
function achievementIdentity(data:StudentReportData):Block {
  const p=new Paint(), pad=13, avatar=data.student.avatar, textX=M+pad+(avatar?49:0);
  const name=wrapText(data.student.name, W-(textX-M)-pad,18,"bold");
  const className=data.student.assignedArabicClass&&(!data.enrolledDepartments||data.enrolledDepartments.includes("arabic"))?data.student.assignedArabicClass:undefined;
  const classLines=className?wrapText("Arabic class: "+className,W-(textX-M)-pad,9.3):[];
  const idHeight=Math.max(65,28+name.length*22+classLines.length*12+6);
  p.rect(M,0,W,idHeight,palette.cream,"#e1d6b5",6);
  if(avatar)p.commands.push({type:"avatar",kind:avatar,x:M+pad,y:7,width:38,height:57});
  p.text("STUDENT",textX,15,7.8,"bold",palette.muted);
  p.lines(name,textX,36,18,"bold",palette.teal,22);
  if(classLines.length)p.lines(classLines,textX,36+name.length*22-5,9.3,"regular",palette.ink,12);
  const fallback:Record<string,string>={arabic:"Arabic & Tajweed",seerah:"Seerah & Tarbiyah","life-skills":"Leadership & Life Skills"};
  const departments=data.enrolledDepartments??[...new Set([...data.evaluations.map(e=>e.department),...data.roadmaps.map(r=>r.department)])];
  let y=idHeight+7;
  for(let i=0;i<departments.length;i+=3) {
    const group=departments.slice(i,i+3), gap=6, cw=(W-gap*(group.length-1))/group.length;
    const labels=group.map(department=>wrapText(fallback[department]??data.roadmaps.find(r=>r.department===department)?.label??department,cw-36,9.1,"bold"));
    const height=Math.max(27,...labels.map(lines=>lines.length*11+12));
    group.forEach((department,j)=>{
      const x=M+j*(cw+gap),style=departmentStyle(department);
      p.rect(x,y,cw,height,style.background,palette.border,4);
      p.icon(departmentIcon(department),x+9,y+(height-14)/2,14,style.accent);
      p.lines(labels[j],x+29,y+(height-labels[j].length*11)/2+9,9.1,"bold",style.accent,11);
    });
    y+=height+5;
  }
  return p.block(y);
}

function compactHeading(title:string,icon:ReportIcon):Block {
  const p=new Paint();p.icon(icon,M,2,14,palette.teal);p.text(title,M+21,13,11.3,"bold",palette.teal);p.line(M,19,W,"#d9d4c3");return p.block(24);
}

/** Side-by-side verified assessment cards save space for clear evaluation
 * rows without shrinking type or omitting source evidence. */
function achievementAssessments(flow:PageFlow,assessments:DepartmentAssessment[]){
  flow.heading("Academic assessment","Verified results",9);
  for(let i=0;i<assessments.length;i+=2){
    const items=assessments.slice(i,i+2),gap=8,cw=(W-gap*(items.length-1))/items.length;
    const cards=items.map(item=>{
      const ratio=recordedRatio(item.obtainedMarks,item.maximumMarks);
      const score=ratio?.percentage??(validPercentage(item.percentage)?item.percentage:undefined);
      return {item,score,label:wrapText(item.label,cw-23,9.2,"bold"),result:wrapText(assessmentText(item),cw-23,10,"bold"),evidence:item.evidence?wrapText(item.evidence,cw-23,8.3):[]};
    });
    const longest=Math.max(...cards.map(c=>c.label.length*11.8+c.result.length*12.4+c.evidence.length*10.8));
    // Exceptionally lengthy evidence uses the existing full-width rows.
    if(longest>170){liveAssessmentCards(flow,items);continue;}
    const height=Math.max(48,...cards.map(c=>12+c.label.length*11.8+c.result.length*12.4+c.evidence.length*10.8+(c.score!==undefined?9:0)));
    const p=new Paint();
    cards.forEach((card,j)=>{
      const x=M+j*(cw+gap),style=departmentStyle(card.item.department);
      p.rect(x,0,cw,height,palette.white,palette.border,5);p.rect(x,0,3,height,style.accent);
      p.lines(card.label,x+11,14,9.2,"bold",style.accent,11.8);
      const resultY=14+card.label.length*11.8;
      p.lines(card.result,x+11,resultY,10,"bold",palette.ink,12.4);
      p.lines(card.evidence,x+11,resultY+card.result.length*12.4,8.3,"regular",palette.muted,10.8);
      if(card.score!==undefined){
        const trackY=height-7,trackW=cw-22;p.rect(x+11,trackY,trackW,3,palette.track,undefined,1.5);
        if(card.score>0)p.rect(x+11,trackY,trackW*card.score/100,3,style.accent,undefined,1.5);
      }
    });
    flow.add(p.block(height),i?6:0);
  }
}

/** Retain the original planned themes, not invented personal outcomes. */
function achievementRoadmap(data:StudentReportData):Block[]{
  const planner=data.communityPlanner??[];
  if(!planner.length)return [];
  const blocks:Block[]=[];
  for(let i=0;i<planner.length;i+=3){
    const entries=planner.slice(i,i+3),gap=7,cw=(W-gap*(entries.length-1))/entries.length;
    const labels=entries.map(v=>wrapText(v.month,cw-20,8.1,"bold"));
    const topics=entries.map(v=>wrapText(v.topic,cw-20,8.8));
    const height=Math.max(46,...topics.map((lines,j)=>12+labels[j].length*10.3+lines.length*11.3+4));
    const p=new Paint();
    entries.forEach((entry,j)=>{
      const x=M+j*(cw+gap);
      p.rect(x,0,cw,height,j===1?palette.paleTeal:palette.cream,palette.border,5);
      p.lines(labels[j],x+10,14,8.1,"bold",palette.teal,10.3);
      p.lines(topics[j],x+10,15+labels[j].length*10.3,8.8,"regular",palette.ink,11.3);
    });
    blocks.push(p.block(height));
  }
  return blocks;
}

function achievementRecognition(data:StudentReportData):Block[]{
  const c=data.community;
  if(!c)return [];
  const items=[
    ...(c.badges??[]).map(b=>({label:b.title,text:b.reason||"Character badge"})),
    ...(c.weeklyRecognition??[]).map(a=>({label:a.title,text:recognitionDescription(a)})),
    ...(c.linkedFamilyRecognition??[]).map(a=>({label:a.title,text:recognitionDescription(a,true)})),
  ];
  const blocks:Block[]=[];
  const size=8.8,leading=11.5,labelWidth=138;
  for(const item of items){
    const labels=wrapText(item.label,labelWidth-12,9,"bold"),body=wrapText(item.text,W-labelWidth-12,size);
    for(let off=0;off<Math.max(labels.length,body.length);off+=30){
      const l=labels.slice(off,off+30),v=body.slice(off,off+30),p=new Paint();
      if(off&&!l.length)l.push("Continued");
      p.lines(l,M+3,10,9,"bold",palette.teal,leading);
      p.lines(v,M+labelWidth,10,size,"regular",palette.ink,leading);
      blocks.push(p.block(Math.max(l.length,v.length)*leading+5));
    }
  }
  const participation=c.participation;
  const facts=participation?[
    participation.classEvents!==undefined?number(participation.classEvents)+(participation.classEvents===1?" class participation session":" class participation sessions"):"",
    participation.qabilaChatDays!==undefined?number(participation.qabilaChatDays)+(participation.qabilaChatDays===1?" day contributing to Qabila chat":" days contributing to Qabila chat"):"",
    participation.communityChatDays!==undefined?number(participation.communityChatDays)+(participation.communityChatDays===1?" day contributing to community chat":" days contributing to community chat"):"",
    participation.otherRecorded,
  ].filter(Boolean):[];
  // Translate one actual submitted observation into natural, attributed
  // feedback rather than inferring behaviour from reward/attendance counts.
  const observed=data.evaluations.filter(e=>!data.enrolledDepartments||data.enrolledDepartments.includes(e.department));
  const order=["Proactive and supportive","Actively participates","Participates occasionally","Requires encouragement"];
  const observation=order.map(value=>observed.find(e=>e.community===value)).find(Boolean);
  const observationText=observation?.community==="Proactive and supportive"?" recognised your proactive, supportive involvement.":
    observation?.community==="Actively participates"?" noted active participation.":
    observation?.community==="Participates occasionally"?" noted occasional participation. Try taking a small role in a group activity.":
    observation?.community==="Requires encouragement"?" identified participation as an area to encourage. Start with one small group activity.":"";
  const impression=observation&&observationText?"Your "+observation.departmentLabel+" teacher"+observationText:"";
  if(facts.length||impression){
    const text=[impression,facts.length?"Participation: "+facts.join(" · ")+".":"",!impression?"Keep finding ways to take part and support others.":""].filter(Boolean).join(" ");
    const lines=wrapText(text,W-22,size);
    for(let i=0;i<lines.length;i+=30){
      const p=new Paint(),chunk=lines.slice(i,i+30),height=14+chunk.length*leading;
      p.rect(M,0,W,height,palette.offWhite,palette.border,4);p.lines(chunk,M+11,13,size,"regular",palette.ink,leading);
      blocks.push(p.block(height));
    }
  }

  return blocks;
}

function achievementStrip(data:StudentReportData):Block[] {
  const c=data.community;
  if(!c)return [];
  const blocks:Block[]=[];
  const metric=(label:string,value:string,icon:ReportIcon)=>({label,value,icon});
  const values=[
    ...(c.qabilaName||c.role?[metric(c.qabilaName?"QABILA"+(c.role?" · "+c.role.toUpperCase():""):"QABILA ROLE",c.qabilaName??c.role!,"people")]:[]),
    ...(c.netPoints!==undefined?[metric("QABILA CREDITS",number(c.netPoints),"chart")]:[]),
    ...(c.badges?.length?[metric("BADGES",number(c.badges.length),"award")]:[]),
    ...(c.weeklyRecognition?.length?[metric("WEEKLY AWARDS",number(c.weeklyRecognition.reduce((sum,a)=>sum+(a.count??1),0)),"award")]:[]),
  ];
  if(values.length){
    const p=new Paint(),gap=6,cw=(W-gap*(values.length-1))/values.length;
    const cards=values.map(v=>({v,labels:wrapText(v.label,cw-24,7.2,"bold"),lines:wrapText(v.value,cw-20,v.icon==="people"?10.7:19,"bold")}));
    const height=Math.max(50,...cards.map(({v,labels,lines})=>18+labels.length*9+lines.length*(v.icon==="people"?13:21)+5));
    cards.forEach(({v,labels,lines},i)=>{
      const x=M+i*(cw+gap),size=v.icon==="people"?10.7:19;
      p.rect(x,0,cw,height,i%2?palette.paleTeal:palette.cream,palette.border,5);
      p.icon(v.icon,x+cw-20,6,11,palette.teal);
      p.lines(labels,x+9,13,7.2,"bold",palette.muted,9);
      p.lines(lines,x+9,16+labels.length*9+size*.72,size,"bold",palette.teal,v.icon==="people"?13:21);
    });
    blocks.push(p.block(height));
  }
  if(c.contributions?.length){
    const contributions=c.contributions;
    for(let i=0;i<contributions.length;i+=6){
      const p=new Paint(),cw=W/2,entries=contributions.slice(i,i+6);
      p.text(i?"YOUR CONTRIBUTIONS · CONTINUED":"YOUR CONTRIBUTIONS",M,10,7.8,"bold",palette.teal);
      let y=17;
      for(let j=0;j<entries.length;j+=2){
        const group=entries.slice(j,j+2);
        const labels=group.map(row=>wrapText(row.label,cw-66,8.5));
        const h=Math.max(15,...labels.map(l=>l.length*10.5+4));
        group.forEach((row,k)=>{
          const x=M+k*cw;
          p.rect(x,y+2,6,6,palette.contribution[(i+j+k)%palette.contribution.length],undefined,1);
          p.lines(labels[k],x+11,y+8,8.5,"regular",palette.ink,10.5);
          p.text(number(row.points),x+cw-12,y+8,8.5,"bold",palette.teal,"right");
        });
        y+=h;
      }
      blocks.push(p.block(y));
    }
  }
  const trackers=[{label:"Sunnah tracker",icon:"sun" as const,t:c.sunnah},{label:"Fardh tracker",icon:"clock" as const,t:c.fardh}]
    .filter(({t})=>t&&([t.recordedDays,t.recordedPoints,t.markedComplete,t.recordedOpportunities].some(n=>n!==undefined)||("prayers" in t&&!!t.prayers?.length)||("submissionCredit" in t&&t.submissionCredit!==undefined)||("taskCredit" in t&&t.taskCredit!==undefined)));
  if(trackers.length){
    const p=new Paint(),gap=9,cw=(W-gap*(trackers.length-1))/trackers.length;
    const tiles=trackers.map(({label,icon,t})=>{
      const tracker=t! as NonNullable<NonNullable<StudentReportData["community"]>["sunnah"]> & NonNullable<NonNullable<StudentReportData["community"]>["fardh"]>;
      const days=tracker.recordedDays!==undefined?number(tracker.recordedDays)+(tracker.recordedDays===1?" day shared":" days shared"):"";
      const points=tracker.recordedPoints!==undefined?number(tracker.recordedPoints)+" reward points":"";
      const headline=wrapText([days,points].filter(Boolean).join(" · ")||"Shared habit check-ins",cw-22,10,"bold");
      const ratio=recordedRatio(tracker.markedComplete,tracker.recordedOpportunities);
      const lines:string[]=[];
      if(ratio)lines.push(number(ratio.numerator)+" of "+number(ratio.denominator)+(icon==="clock"?" prayer entries":" task entries")+" marked complete");
      if(tracker.submissionCredit!==undefined||tracker.taskCredit!==undefined){
        lines.push([tracker.submissionCredit!==undefined?number(tracker.submissionCredit)+" for check-ins":"",tracker.taskCredit!==undefined?number(tracker.taskCredit)+" for tasks":""].filter(Boolean).join(" · "));
      }
      const prayers=tracker.prayers??[];
      // Pair every prayer name with its own count so numbers never hang alone
      // on a new line. The ratios refer only to submitted check-ins.
      const prayerGroups: {prayer:string;value:string}[][]=[];
      for(let i=0;i<prayers.length;i+=5)prayerGroups.push(prayers.slice(i,i+5).map(r=>({prayer:r.prayer,value:number(r.markedComplete)+"/"+number(r.recorded)})));
      const prayerRows=prayerGroups.map(group=>{
        const tileW=(cw-22)/group.length;
        const items=group.map(r=>({label:wrapText(r.prayer,tileW-5,7.6),value:wrapText(r.value,tileW-5,8.3,"bold")}));
        const labelLines=Math.max(...items.map(r=>r.label.length)),valueLines=Math.max(...items.map(r=>r.value.length));
        return {items,tileW,labelLines,height:labelLines*9.2+valueLines*10.3+2};
      });
      return {label,icon,headline,lines:lines.flatMap(line=>wrapText(line,cw-22,8.8)),prayerRows};
    });
    const height=Math.max(49,...tiles.map(t=>25+t.headline.length*12+t.lines.length*11.4+t.prayerRows.reduce((sum,r)=>sum+r.height,0)+8));
    tiles.forEach((tile,i)=>{
      const x=M+i*(cw+gap);
      p.rect(x,0,cw,height,tile.icon==="sun"?palette.cream:palette.paleTeal,palette.border,5);
      p.icon(tile.icon,x+10,7,13,palette.teal);p.text(tile.label,x+29,17,10,"bold",palette.teal);
      p.lines(tile.headline,x+11,32,10,"bold",palette.teal,12);
      p.lines(tile.lines,x+11,32+tile.headline.length*12,8.8,"regular",palette.ink,11.4);
      let y=32+tile.headline.length*12+tile.lines.length*11.4;
      for(const row of tile.prayerRows){
        row.items.forEach((entry,j)=>{
          const tx=x+11+j*row.tileW+row.tileW/2;
          entry.label.forEach((label,k)=>p.text(label,tx,y+k*9.2,7.6,"regular",palette.muted,"center"));
          entry.value.forEach((value,k)=>p.text(value,tx,y+row.labelLines*9.2+k*10.3,8.3,"bold",palette.teal,"center"));
        });
        y+=row.height;
      }
    });
    const personalStep=trackers.length>1?"Build on your check-ins by choosing one small Sunnah habit and keeping a steady prayer routine.":trackers[0].icon==="sun"?"Choose one Sunnah habit to practise each day, and celebrate the small steps.":"Use your prayer check-ins to support a steady routine, one day at a time.";
    const encouragement=wrapText(personalStep,W,8.7,"bold");
    p.lines(encouragement,M,height+13,8.7,"bold",palette.teal,11);
    const note=wrapText("Self/family-reported check-ins only. Rewards are not worship grades. Missing entries do not mean missed prayers or lack of effort.",W,7.8);
    p.lines(note,M,height+15+encouragement.length*11,7.8,"regular",palette.muted,10);
    blocks.push(p.block(height+17+encouragement.length*11+note.length*10));
  }

  return blocks;
}

function achievementRemark(e:TeacherEvaluation,body:string[],size:number,leading:number,continued=false):Block {
  const p=new Paint(),style=departmentStyle(e.department),pad=12;
  const title=wrapText(e.departmentLabel+(e.teacherName?" | "+e.teacherName:"")+(continued?" | Continued":""),W-2*pad-19,10.5,"bold");
  const top=18+title.length*13,height=top+body.length*leading+5;
  p.rect(M,0,W,height,style.background,palette.border,5);p.rect(M,0,3,height,style.accent);
  p.icon(departmentIcon(e.department),M+pad,7,13,style.accent);
  p.lines(title,M+pad+20,16,10.5,"bold",style.accent,13);
  p.lines(body,M+pad,top,size,"regular",palette.ink,leading);
  return p.block(height);
}

function achievementFeedback(flow:PageFlow, evaluations:TeacherEvaluation[],reserve=0){
  const remarks=evaluations.filter(e=>e.remarks?.trim());
  if(!remarks.length){paragraph(flow,"No teacher remarks recorded for this term.",9,palette.muted);return;}
  // Prefer a single readable back page. Never shorten the original review.
  const variants=[{size:10.5,leading:14},{size:10,leading:13.3},{size:9.3,leading:12.4}];
  const plans=variants.map(v=>({...v,items:remarks.map(e=>({e,lines:wrapText(e.remarks!,W-26,v.size)}))}));
  const plan=plans.find(v=>v.items.reduce((sum,{e,lines})=>sum+achievementRemark(e,lines,v.size,v.leading).height+8,0)<=flow.bottom-flow.y-reserve)??plans.at(-1)!;
  const freshY=134+wrapText(flow.data.student.name,W,10,"bold").length*12;
  for(const {e,lines} of plan.items){
    let off=0;
    while(off<lines.length){
      const whole=achievementRemark(e,lines.slice(off),plan.size,plan.leading,off>0);
      if(whole.height+8<=flow.bottom-flow.y){flow.add(whole,8);break;}
      // If the remaining complete card fits on a new sheet, move it intact.
      if(whole.height+8<=flow.bottom-freshY&&flow.y>freshY+.01){flow.start("feedback",true);continue;}
      let n=Math.min(lines.length-off,Math.max(1,Math.floor((flow.bottom-flow.y-35)/plan.leading)));
      while(n>1&&achievementRemark(e,lines.slice(off,off+n),plan.size,plan.leading,off>0).height+8>flow.bottom-flow.y)n--;
      const block=achievementRemark(e,lines.slice(off,off+n),plan.size,plan.leading,off>0);
      if(block.height+8>flow.bottom-flow.y){flow.start("feedback",true);continue;}
      flow.add(block,8);off+=n;
      if(off<lines.length)flow.start("feedback",true);
    }
  }
}

function layoutAtHeight(data:StudentReportData, appendedPageCount:number, pageHeight:number):ReportPage[]{
  const flow=new PageFlow(data,false,false,false,false,true,pageHeight);
  const inScope=(department:string)=>!data.enrolledDepartments||data.enrolledDepartments.includes(department);
  const evaluations=data.evaluations.filter(e=>inScope(e.department));
  const assessments=data.assessments.filter(item=>inScope(item.department)&&(!!recordedRatio(item.obtainedMarks,item.maximumMarks)?.denominator||validPercentage(item.percentage)||!!item.qualitativeResult));
  flow.start("academic");
  flow.add(achievementIdentity(data));
  if(assessments.length)achievementAssessments(flow,assessments);
  else paragraph(flow,"No verified academic assessment recorded for this term.",8.8,palette.muted,6);
  for(let i=0;i<evaluations.length;i+=3){
    const entries=evaluations.slice(i,i+3);
    const rows:EvaluationRow[]=[
      {label:"Character & Adab",icon:"heart",values:entries.map(e=>e.character??"")},
      {label:"Personal Development",icon:"growth",values:entries.map(e=>e.development??"")},
      {label:"Qabila & Community",icon:"people",values:entries.map(e=>e.community??"")},
      {label:"Homework Assessment",icon:"checklist",values:entries.map(e=>e.homework??"")},
      {label:"Homework %",icon:"chart",percentage:true,values:entries.map(e=>supportedHomeworkPercentage(e)===undefined?"":homeworkText(e))},
    ];
    liveEvaluationMatrix(flow,entries,rows.filter(r=>r.values.some(Boolean)),i>0);
  }
  if(!evaluations.length)paragraph(flow,"No submitted teacher evaluation recorded for this term.",8.8,palette.muted,4);
  const homework=recordedRatio(data.homework?.submitted,data.homework?.assigned);
  if(homework||data.homeworkSubmittedCount!==undefined)paragraph(flow,homework? "Homework: "+number(homework.numerator)+" / "+number(homework.denominator)+" assignments submitted"+(homework.percentage!==undefined?" ("+percent(homework.percentage)+")":"")+".":"Homework: "+number(data.homeworkSubmittedCount)+" assignments submitted through the portal.",8.8,palette.teal,9,"bold");
  const community=achievementStrip(data), deferred:Block[]=[], roadmap=achievementRoadmap(data),recognition=achievementRecognition(data);
  const roadmapTitle="Community Building roadmap | "+(data.plannerPeriod??"Next term");
  let roadmapOnFront=false;
  const roadmapRequired=roadmap.length?compactHeading(roadmapTitle,"route").height+7+roadmap.reduce((sum,b)=>sum+b.height+4,0):0;
  // The shared roadmap is a compact row of future goals. Use available front
  // page space before sending the lengthier evidence and recognition to page 2.
  const tryFrontRoadmap=()=>{
    const heading=compactHeading(roadmapTitle,"route");
    if(!roadmap.length||roadmapOnFront||flow.y+roadmapRequired>flow.bottom)return;
    flow.add(heading,7);
    flow.pages.at(-1)!.sectionStarts.push("roadmap");
    for(const block of roadmap)flow.add(block,4);
    roadmapOnFront=true;
  };
  if(community.length){
    const heading=compactHeading("Character & community achievements","people");
    if(flow.y+heading.height+community[0].height+18<=flow.bottom){
      flow.add(heading,13);
      flow.pages.at(-1)!.sectionStarts.push("community");
      flow.add(community[0],5);
      // Reserve the future plan as a final row where possible; fill spare
      // space first with community evidence in its original order.
      const reserveRoadmap=flow.y+roadmapRequired<=flow.bottom?roadmapRequired:0;
      for(const block of community.slice(1)){
        if(deferred.length||flow.y+block.height+5+reserveRoadmap>flow.bottom)deferred.push(block);
        else flow.add(block,5);
      }
      tryFrontRoadmap();
    }else deferred.push(...community);
  }
  if(!community.length&&!recognition.length)paragraph(flow,"No verified community activity or recognition recorded for this term.",8.8,palette.muted,8);
  if(!roadmapOnFront)tryFrontRoadmap();
  // Move complete recognition rows into otherwise unused front-side space.
  // A heading is emitted only when at least one entire row fits.
  let recognitionOnFront=0;
  if(recognition.length){
    const heading=compactHeading("Recognition & participation","award");
    const first=recognition[0];
    if(flow.y+heading.height+first.height+15<=flow.bottom){
      flow.add(heading,10);
      if(!flow.pages.at(-1)!.sectionStarts.includes("community"))flow.pages.at(-1)!.sectionStarts.push("community");
      for(const block of recognition){
        if(flow.y+block.height+5>flow.bottom)break;
        flow.add(block,5);recognitionOnFront++;
      }
    }
  }
  const remainingRecognition=recognition.slice(recognitionOnFront);
  // Plan the reverse before selecting a comfortable review typography.
  // A taller sheet is selected only when the complete content cannot fit.
  const remainingRoadmap=roadmapOnFront?[]:roadmap;
  const closing=data.closingNote??"Keep seeking beneficial knowledge and putting your learning into practice.";
  const lines=wrapText(closing,W,9.2),closingHeight=lines.length*12+5;
  const sectionHeight=(blocks:Block[])=>blocks.length?34+blocks.reduce((sum,b)=>sum+b.height+5,0):0;
  const reserve=sectionHeight(deferred)+sectionHeight(remainingRecognition)+sectionHeight(remainingRoadmap)+closingHeight+8;
  flow.start("feedback");
  achievementFeedback(flow,evaluations,reserve);
  const addSection=(title:string,icon:ReportIcon,blocks:Block[],section?:"community"|"roadmap")=>{
    if(!blocks.length)return;
    const heading=compactHeading(title,icon);
    flow.ensure(heading.height+blocks[0].height+15);
    flow.add(heading,10);
    if(section&&!flow.pages.at(-1)!.sectionStarts.includes(section))flow.pages.at(-1)!.sectionStarts.push(section);
    for(const block of blocks)flow.add(block,5);
  };
  addSection("Everyday habits & community progress","people",deferred,"community");
  addSection(recognitionOnFront?"Recognition & participation (continued)":"Recognition & participation","award",remainingRecognition,"community");
  addSection(roadmapTitle,"route",remainingRoadmap,"roadmap");
  paragraph(flow,closing,9.2,palette.teal,10,"bold");
  return flow.finish(appendedPageCount);
}


/** The main report is always exactly two matching portrait sides. Prefer A4,
 * then increase the page height only as much as measured content requires.
 * Keep the same width, font floors and original text. The PDF format supports
 * up to 14,400 points; stop safely for pathological inputs instead of clipping. */
export function layoutStudentReport(data:StudentReportData, appendedPageCount=0):ReportPage[]{
  const step=6, maxHeight=14000;
  const attempt=(height:number):ReportPage[]|undefined=>{
    try{
      const result=layoutAtHeight(data,appendedPageCount,height);
      return result.length===2?result:undefined;
    }catch(error){
      if(error instanceof Error&&/Report block is too large|Report content exceeds the printable area/.test(error.message))return undefined;
      throw error;
    }
  };
  const normal=attempt(A4.height);
  if(normal)return normal;
  let low=0, high=16, best:ReportPage[]|undefined;
  // Search exponentially to find a safe bound, then refine in 6pt steps.
  const maxSteps=Math.floor((maxHeight-A4.height)/step);
  while(high<=maxSteps){
    best=attempt(A4.height+high*step);
    if(best)break;
    low=high;
    if(high===maxSteps)break;
    high=Math.min(maxSteps,high*2);
  }
  if(!best)throw new Error("Report content exceeds the two-sided PDF size limit.");
  while(high-low>1){
    const middle=Math.floor((low+high)/2);
    const candidate=attempt(A4.height+middle*step);
    if(candidate){best=candidate;high=middle;}else low=middle;
  }
  return best;
}

/** Deterministic preflight of the same coordinates used by the PDF renderer.
 * Background cards, rules and borders intentionally overlap their contents.
 * Only foreground text, icons and images are collision-tested; small glyph
 * metric rounding differences are allowed. No student text enters diagnostics. */
export function auditReportLayout(pages:ReportPage[]){
  type Bounds={x:number;y:number;right:number;bottom:number;type:string};
  const issues:{page:number;kind:string}[]=[];
  const issue=(page:number,kind:string)=>{if(!issues.some(v=>v.page===page&&v.kind===kind))issues.push({page,kind});};
  for(const [index,page] of pages.entries()){
    const n=index+1,foreground:Bounds[]=[],height=page.height??A4.height,shift=height-A4.height;
    for(const c of page.commands){
      const box:Bounds=c.type==="text"
        ?{x:c.x,y:c.y-c.size*.76,right:c.x+measureText(c.text,c.size,c.font),bottom:c.y+c.size*.22,type:c.type}
        :{x:c.x,y:c.y,right:c.x+c.width,bottom:c.y+("height" in c?c.height:0),type:c.type};
      if(![box.x,box.y,box.right,box.bottom].every(Number.isFinite)||box.right<box.x||box.bottom<box.y||box.x<-.01||box.y<-.01||box.right>A4.width+.01||box.bottom>height+.01){
        issue(n,"outside report page");continue;
      }
      if(c.type==="text"&&(box.x<18||box.right>A4.width-18||box.y<18||box.bottom>824+shift||(c.y>790+shift&&c.y<799+shift)))issue(n,"outside printable text area");
      if(c.type==="text"||c.type==="icon"||c.type==="avatar"||c.type==="logo")foreground.push(box);
    }
    for(let i=0;i<foreground.length;i++)for(let j=i+1;j<foreground.length;j++){
      const a=foreground[i],b=foreground[j];
      if(a.type!=="text"&&b.type!=="text")continue;
      const w=Math.min(a.right,b.right)-Math.max(a.x,b.x),h=Math.min(a.bottom,b.bottom)-Math.max(a.y,b.y);
      if(w>1.5&&h>1.5)issue(n,"foreground overlap");
    }
  }
  if(!pages.length)issue(0,"empty report");
  return issues;
}
