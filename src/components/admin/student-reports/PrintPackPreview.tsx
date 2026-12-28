"use client";

import { useState } from "react";
import { Download, ExternalLink, FileText, BookOpen, CalendarDays, Check, Gift } from "lucide-react";

type PrintFile = {
  key: string;
  label: string;
  theme: "arabic" | "seerah" | "life-skills";
  kind: "report" | "planner" | "combined";
  pages: number;
};
type SharedAttachment = { key: string; label: string; pages: number; description: string; pdfPath: string };
const groups = [
  { theme: "arabic", label: "Arabic & Tajweed", accent: "#a1782d" },
  { theme: "seerah", label: "Seerah & Tarbiyah", accent: "#285653" },
  { theme: "life-skills", label: "Leadership & Life Skills", accent: "#537564" },
] as const;

export function PrintPackPreview({pdfPath,files,sharedAttachment}:{pdfPath:string;files:PrintFile[];sharedAttachment?:SharedAttachment}) {
  const [active,setActive]=useState("individual");
  const selected=files.find(file=>file.key===active);
  const selectedGift=sharedAttachment?.key===active ? sharedAttachment : undefined;
  const individual=!selected&&!selectedGift;
  const fileCount=files.length+1+(sharedAttachment?1:0);
  const href=(key?:string)=>key?pdfPath+"&document="+encodeURIComponent(key):pdfPath;
  const currentHref=selectedGift?.pdfPath??href(selected?.key);
  const selectedTitle=selectedGift?.label??selected?.label??"Individual student report";
  const selectClass=(isActive:boolean)=>"flex w-full items-start gap-3 rounded-lg p-3 text-left text-sm transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#214b4b] "+(isActive?"bg-[#eaf1ed] text-[#214b4b] ring-1 ring-inset ring-[#a9c3b8]":"hover:bg-slate-50 text-[#223840]");
  return <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white" aria-labelledby="print-pack-title">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-4 sm:px-6">
      <div>
        <h2 id="print-pack-title" className="text-xl font-semibold text-[#214b4b]">Student report pack</h2>
        <p className="mt-1 text-sm text-slate-600">Review the individual report, matching class documents and any shared print attachments.</p>
      </div>
      <span className="rounded-full bg-[#fff9e8] px-3 py-1.5 text-xs font-semibold text-[#795621]">{fileCount} {fileCount===1?"PDF":"PDFs"} · Private draft</span>
    </div>
    <div className="grid min-w-0 lg:grid-cols-[300px_minmax(0,1fr)]">
      <nav aria-label="Report document selection" className="space-y-4 border-b border-slate-200 p-3 sm:p-4 lg:border-b-0 lg:border-r">
        <button type="button" className={selectClass(individual)} aria-pressed={individual} onClick={()=>setActive("individual")}>
          <FileText className="mt-0.5 h-5 w-5 shrink-0" aria-hidden/>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">Individual student report</span>
            <span className="mt-1 block text-xs font-normal text-slate-600">Academic progress, community & roadmap</span>
          </span>
          {individual&&<Check className="h-4 w-4 shrink-0" aria-hidden/>}
        </button>
        <div className="border-t border-slate-200 pt-3">
          <h3 className="px-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Separate departmental print files</h3>
          {groups.map(group=>{
            const items=files.filter(file=>file.theme===group.theme);
            if(!items.length)return null;
            return <div key={group.theme} className="mt-4">
              <h4 className="mb-1 flex items-center gap-2 px-2 text-sm font-semibold" style={{color:group.accent}}>
                <span aria-hidden className="h-2 w-2 rounded-full" style={{backgroundColor:group.accent}}/>{group.label}
              </h4>
              {items.map(file=>{
                const isActive=selected?.key===file.key;
                const title=file.kind==="planner"?"Next-term planner":file.kind==="report"?"Learning report":"Report and planner";
                const Icon=file.kind==="planner"?CalendarDays:BookOpen;
                return <button key={file.key} type="button" aria-label={"Preview "+file.label} aria-pressed={isActive} onClick={()=>setActive(file.key)} className={selectClass(isActive)}>
                  <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden/>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{title}</span>
                    <span className="mt-0.5 block text-xs font-normal text-slate-600">{file.pages} {file.pages===1?"page":"pages"} · A4</span>
                  </span>
                  {isActive&&<Check className="h-4 w-4 shrink-0" aria-hidden/>}
                </button>;
              })}
            </div>;
          })}
          {!files.length&&<p className="mt-3 px-2 text-sm text-slate-600">No approved departmental files match this learner. Check the private review checklist.</p>}
        </div>
        {sharedAttachment&&<div className="border-t border-slate-200 pt-3">
          <h3 className="px-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Shared print attachment</h3>
          <button type="button" className={selectClass(!!selectedGift)} aria-pressed={!!selectedGift} aria-label={"Preview "+sharedAttachment.label} onClick={()=>setActive(sharedAttachment.key)}>
            <Gift className="mt-0.5 h-5 w-5 shrink-0" aria-hidden/>
            <span className="min-w-0 flex-1"><span className="block font-semibold">{sharedAttachment.label}</span><span className="mt-1 block text-xs font-normal text-slate-600">{sharedAttachment.description} · 2 pages</span></span>
            {selectedGift&&<Check className="h-4 w-4 shrink-0" aria-hidden/>}
          </button>
        </div>}
      </nav>
      <div className="min-w-0 space-y-3 bg-[#f5f7f6] p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
          <div aria-live="polite" className="min-w-0">
            <p className="font-semibold leading-5 text-[#214b4b]">{selectedTitle}</p>
            <p className="mt-1 text-xs text-slate-600">{selectedGift?"Two A4 pages · One double-sided sheet":selected?selected.pages+" "+(selected.pages===1?"page":"pages")+" · A4 class document":"A4 · Individual student record"}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <a href={currentHref} target="_blank" rel="noopener" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-[#214b4b] hover:bg-slate-50"><ExternalLink className="h-4 w-4" aria-hidden/>Open PDF</a>
            <a href={currentHref+"&download=1"} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#214b4b] px-3 py-2 text-sm font-semibold text-white hover:bg-[#183c3c]"><Download className="h-4 w-4" aria-hidden/>Download PDF</a>
          </div>
        </div>
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <iframe key={currentHref} title={selectedTitle+(selectedGift?" print preview":" private draft preview")} src={currentHref+"#view=FitH&toolbar=1"} className="block h-[76vh] min-h-[500px] w-full border-0"/>
        </div>
        <p className="px-1 text-xs text-slate-600">{selectedGift?"Print this original PDF separately in portrait, double-sided, flip on the long edge at actual size. Use card stock or laminate if desired.":"Use the PDF viewer to zoom, navigate and print at A4 actual size. For a larger view, open the selected PDF."}</p>
      </div>
    </div>
  </section>;
}
