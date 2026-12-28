"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";

type Learner={id:string;name:string;summary:string;submitted:number;departmentCount:number};
export function ReportGalleryRoster({learners,campaign,selected,view}:{learners:Learner[];campaign:string;selected:string;view:string}){
  const [search,setSearch]=useState("");
  const index=learners.findIndex(learner=>learner.id===selected);
  const needle=search.trim().toLocaleLowerCase();
  const visible=learners.filter(learner=>!needle||learner.name.toLocaleLowerCase().includes(needle));
  const href=(student:string)=>"/admin/term-reporting/report-gallery?"+new URLSearchParams({campaign,student,view});
  return <aside className="min-w-0 rounded-2xl border border-slate-200 bg-white lg:sticky lg:top-4 lg:self-start">
    <div className="space-y-3 border-b border-slate-200 p-4">
      <div className="flex items-center justify-between gap-2"><h2 className="font-semibold text-[#214b4b]">Students</h2><span className="text-xs text-slate-600">{index+1} / {learners.length}</span></div>
      <div className="relative"><Search aria-hidden className="absolute left-3 top-3 h-4 w-4 text-slate-500"/><input aria-label="Search students" placeholder="Search student name" value={search} onChange={event=>setSearch(event.target.value)} className="w-full rounded-lg border py-2.5 pl-9 pr-3 text-sm"/></div>
      <div className="flex gap-2">
        {index>0?<Link prefetch={false} href={href(learners[index-1].id)} className="flex flex-1 items-center justify-center gap-1 rounded-lg border px-2 py-2 text-xs font-semibold"><ChevronLeft aria-hidden className="h-4 w-4"/> Previous</Link>:<span className="flex-1 rounded-lg border px-2 py-2 text-center text-xs text-slate-400">Previous</span>}
        {index>=0&&index<learners.length-1?<Link prefetch={false} href={href(learners[index+1].id)} className="flex flex-1 items-center justify-center gap-1 rounded-lg border px-2 py-2 text-xs font-semibold">Next <ChevronRight aria-hidden className="h-4 w-4"/></Link>:<span className="flex-1 rounded-lg border px-2 py-2 text-center text-xs text-slate-400">Next</span>}
      </div>
    </div>
    <nav aria-label="Student report selection" className="max-h-[36vh] space-y-1 overflow-y-auto p-2 lg:max-h-[76vh]">
      {visible.map(learner=><Link prefetch={false} key={learner.id} href={href(learner.id)} aria-current={selected===learner.id?"page":undefined} className={"block rounded-xl p-3 "+(selected===learner.id?"bg-[#eaf1ed] ring-1 ring-inset ring-[#a9c3b8]":"hover:bg-slate-50")}>
        <span className="block text-sm font-semibold text-[#214b4b]">{learner.name}</span>
        <span className="mt-1 block text-xs text-slate-600">{learner.summary}</span>
        <span className="mt-1 block text-xs text-slate-600">{learner.submitted}/{learner.departmentCount} departments submitted</span>
      </Link>)}
      {!visible.length&&<p className="p-3 text-sm text-slate-600">No matching student names.</p>}
    </nav>
  </aside>;
}
