import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {stripTypeScriptTypes} from "node:module";
import {createHash} from "node:crypto";
import JSZip from "jszip";
import * as pdfLib from "pdf-lib";

function load(path,deps={}){
  const exports={},names=[];
  const source=stripTypeScriptTypes(readFileSync(path,"utf8"),{mode:"transform"})
    .replace(/^import\s+["']server-only["'];?$/gm,"")
    .replace(/^import\s+\{([^}]+)\}\s+from\s+["']([^"']+)["'];?$/gm,(_,bindings,name)=>"const {"+bindings+"}=require("+JSON.stringify(name)+");")
    .replace(/^import\s+(\w+)\s+from\s+["']([^"']+)["'];?$/gm,(_,binding,name)=>"const "+binding+"=require("+JSON.stringify(name)+");")
    .replace(/^export\s+(async function|function|const)\s+(\w+)/gm,(_,kind,name)=>{names.push(name);return kind+" "+name;})
    +"\n"+names.map(name=>"exports."+name+" = "+name+";").join("\n");
  // Evaluate local source with explicit dependencies in the same realm as pdf-lib.
  new Function("exports","require",source)(exports,name=>{
    if(!(name in deps))throw Error("Unexpected dependency "+name);return deps[name];
  });
  return exports;
}
const approval=load("src/lib/student-reports/print-approval.ts",{"node:crypto":{createHash}});
const packs=load("src/lib/student-reports/packs.ts");
const metadata=load("src/lib/student-reports/dua-gift.ts");
const gift=load("src/lib/student-reports/dua-gift-pdf.ts",{"node:crypto":{createHash},"./dua-gift":metadata});
const append=load("src/lib/student-reports/append-packs.ts",{"node:crypto":{createHash},"pdf-lib":pdfLib});
const model=load("src/lib/student-reports/model.ts");
const version=load("src/lib/student-reports/review-version.ts",{"node:crypto":{createHash}});
const readiness=load("src/lib/student-reports/readiness.ts");
const term={id:"term",title:"May-December term",startDate:new Date("2026-05-18T00:00:00Z"),endDate:new Date("2026-12-20T00:00:00Z")};
const baseDraft={mode:"student",draft:true,draftWarnings:["No verified homework records."],student:{id:"a",name:"Fictional learner A"},term:{label:"Term",header:"Term",reportingPeriod:"May - December"},enrolledDepartments:["seerah"],evaluations:[],assessments:[],roadmaps:[{department:"seerah",label:"Seerah"}]};
const files=[{key:"seerah-report:report",packKey:"seerah-report",label:"Seerah report",theme:"seerah",kind:"report",firstPage:1,lastPage:1,sha256:"hash"},{key:"seerah-planner:planner",packKey:"seerah-planner",label:"Seerah planner",theme:"seerah",kind:"planner",firstPage:1,lastPage:1,sha256:"hash"}];
const baseline={draft:baseDraft,files,requiredPacks:["seerah-report","seerah-planner"],coverageConflicts:[],complete:true,reviewers:[{userId:"teacher",decision:"APPROVED",revision:"rev"}],revision:"rev"};
test("selection is bounded, nonempty and rejects duplicates and malicious ids",()=>{
  assert.equal(approval.printSelection([]),null);
  assert.equal(approval.printSelection(["a","a"]),null);
  assert.equal(approval.printSelection(["../a"]),null);
  assert.equal(approval.printSelection(Array.from({length:13},(_,i)=>"a"+i)),null);
  assert.equal(approval.printSelection(["a","b"]).join(","),"a,b");
});
test("final approval is exact, version-bound, and never bypasses blockers",()=>{
  const ok=approval.printReadiness(baseline);
  assert.equal(ok.blockers.length,0);assert.equal(ok.exceptions.length,0);
  assert.equal(approval.printApprovalAllowed([ok],[ok.token],true,false),true);
  assert.equal(approval.printApprovalAllowed([ok],[ok.token],false,false),false);
  assert.equal(approval.printApprovalAllowed([ok],["bad"],true,true),false);
  for(const change of [{revision:"other"},{reviewers:[{userId:"teacher",decision:"CHANGES_REQUESTED",revision:"rev"}]}]){
    const current=approval.printReadiness({...baseline,...change});
    assert.notEqual(current.token,ok.token);
    assert.equal(approval.printApprovalAllowed([current],[ok.token],true,true),false);
  }
  const pending=approval.printReadiness({...baseline,complete:false,reviewers:[]});
  assert.equal(pending.blockers.length,0);
  assert.equal(pending.exceptions.length,2);
  assert.equal(approval.printApprovalAllowed([pending],[pending.token],true,false),false);
  assert.equal(approval.printApprovalAllowed([pending],[pending.token],true,true),true);
  for(const change of [{files:[]},{coverageConflicts:["Arabic"]},{reviewers:[{userId:"teacher",decision:"CHANGES_REQUESTED",revision:"rev"}]},{draft:{...baseDraft,enrolledDepartments:["arabic"],arabicPack:"badee"}}]){
    const blocked=approval.printReadiness({...baseline,...change});
    assert.ok(blocked.blockers.length);
    assert.equal(approval.printApprovalAllowed([blocked],[blocked.token],true,true),false);
  }
});
test("actual print layout retains student identification in final and excludes draft mark",()=>{
  const metrics=load("src/lib/student-reports/font-metrics.ts");
  const unicode=load("src/lib/student-reports/unicode-metrics.ts");
  const reportText=load("src/lib/student-reports/report-text.ts",{"./font-metrics":metrics,"./unicode-metrics":unicode});
  const layout=load("src/lib/student-reports/layout.ts",{"./model":model,"./report-text":reportText});
  const getText=data=>layout.layoutStudentReport(data).flatMap(page=>page.commands.filter(command=>command.type==="text").map(command=>command.text)).join("\n");
  assert.match(getText(baseDraft),/ADMIN DRAFT/);
  const final=getText({...baseDraft,draft:false,draftWarnings:undefined});
  assert.doesNotMatch(final,/ADMIN DRAFT|NOT FOR DISTRIBUTION/);
  assert.match(final,/PRIVATE STUDENT RECORD/);
  assert.match(final,/Fictional learner A/);
});
test("two-sided report retains full remarks, omits duplicated roadmaps and grows matching page height",()=>{
  const metrics=load("src/lib/student-reports/font-metrics.ts");
  const unicode=load("src/lib/student-reports/unicode-metrics.ts");
  const reportText=load("src/lib/student-reports/report-text.ts",{"./font-metrics":metrics,"./unicode-metrics":unicode});
  const layout=load("src/lib/student-reports/layout.ts",{"./model":model,"./report-text":reportText});
  const departments=["arabic","seerah","life-skills"];
  const sentence="The learner puts considerable thought into classroom activities and demonstrates good understanding of the topics through careful reflection and practical work. ";
  const draft={...baseDraft,student:{name:"Fictional Learner",assignedArabicClass:"Arabic beginner class"},term:{label:"Term",header:"May to December 2026",reportingPeriod:"18 May 2026 to 20 Dec 2026"},enrolledDepartments:departments,
    evaluations:departments.map((department,i)=>({department,departmentLabel:packs.printThemeLabels[department],teacherName:"Teacher "+i,character:"Usually demonstrated",development:"Good progress",community:"Actively participates",homework:"Good quality and effort",remarks:sentence.repeat([1,12,2][i])})),
    roadmaps:departments.map(department=>({department,label:packs.printThemeLabels[department],termOverview:"This term included language, practical learning and the development of skills through weekly activities.",nextTermOverview:"The next term will extend learning through class activities, teamwork and guided application."})),includedPackLabels:["Learning report"],
    community:{qabilaName:"Qabila Example",netPoints:30},plannerPeriod:"January–June",communityPlanner:[{month:"January–February",topic:"Qabila teamwork, responsibility and personal routines."},{month:"March–April",topic:"Cooperation, service and peer support."},{month:"May–June",topic:"Reflection, leadership and celebrating individual progress."}],closingNote:"Keep seeking beneficial knowledge and putting your learning into practice."};
  const pages=layout.layoutStudentReport(draft);
  assert.equal(pages.length,2);
  assert.equal(pages[0].section,"academic");
  assert.equal(pages[1].section,"feedback");
  const texts=pages.flatMap(page=>page.commands.filter(c=>c.type==="text").map(c=>c.text));
  const expectedCount=draft.evaluations.reduce((total,e)=>total+e.remarks.split("The learner").length-1,0);
  assert.equal(texts.join(" ").split("The learner").length-1,expectedCount);
  assert.doesNotMatch(texts.join(" "),/The next term will extend learning|DEPARTMENTAL ROADMAP/);
  for(const phrase of ["Community Building roadmap","Qabila teamwork, responsibility and personal routines.","Cooperation, service and peer support.","Reflection, leadership and celebrating individual progress."])assert.ok(texts.join(" ").includes(phrase),phrase);
  assert.match(texts.join(" "),/Qabila Example/);
  assert.match(pages[1].commands.filter(c=>c.type==="text").map(c=>c.text).join(" "),/Teacher feedback & next steps/);
  const sparse=layout.layoutStudentReport({...baseDraft,community:undefined});
  assert.equal(sparse.length,2);
  assert.ok(sparse.every(page=>!page.sectionStarts.includes("community")));
  assert.match(sparse.flatMap(p=>p.commands).filter(c=>c.type==="text").map(c=>c.text).join(" "),/No verified community activity/);
  const long=layout.layoutStudentReport({...draft,evaluations:[{...draft.evaluations[1],remarks:sentence.repeat(80)}]});
  assert.equal(long.length,2);
  assert.ok(long[0].height>layout.A4.height);
  assert.equal(long[0].height,long[1].height);
  assert.deepEqual(layout.auditReportLayout(long),[]);
  const longText=long.flatMap(page=>page.commands.filter(c=>c.type==="text").map(c=>c.text)).join(" ");
  assert.equal(longText.split("The learner").length-1,80);
  for(const page of [...pages,...sparse,...long]){
    for(const c of page.commands){
      assert.ok(c.x>=0 && c.y>=0 && c.y<=(page.height??layout.A4.height));
      if(c.type==="text")assert.ok(c.x+layout.measureText(c.text,c.size,c.font)<=layout.A4.width+.5,JSON.stringify(c));
      else if("height" in c)assert.ok(c.y+c.height<=(page.height??layout.A4.height)+.01&&c.x+c.width<=layout.A4.width+.01,JSON.stringify(c));
    }
  }
});
test("achievement cards preserve authorised programme scope and tracker evidence without grading faith",()=>{
  const metrics=load("src/lib/student-reports/font-metrics.ts");
  const unicode=load("src/lib/student-reports/unicode-metrics.ts");
  const reportText=load("src/lib/student-reports/report-text.ts",{"./font-metrics":metrics,"./unicode-metrics":unicode});
  const layout=load("src/lib/student-reports/layout.ts",{"./model":model,"./report-text":reportText});
  const draft={...baseDraft,student:{name:"Example learner",avatar:"girl",assignedArabicClass:"Not in scope"},enrolledDepartments:["seerah","life-skills"],evaluations:[{department:"arabic",departmentLabel:"Arabic & Tajweed",community:"Proactive and supportive",remarks:"Unauthorized Arabic review"},{department:"seerah",departmentLabel:"Seerah & Tarbiyah",character:"Usually demonstrated",community:"Actively participates",remarks:"Original teacher review"}],community:{qabilaName:"Example Qabila",netPoints:50,badges:[{title:"Teamwork",reason:"Supports classmates"}],weeklyRecognition:[{title:"Mumina of the Week",reason:"Positive contribution"}],sunnah:{recordedDays:2,recordedPoints:25,submissionCredit:10,taskCredit:15},fardh:{recordedDays:3,recordedPoints:25,markedComplete:12,recordedOpportunities:15,prayers:[{prayer:"Fajr",markedComplete:2,recorded:3}]}},closingNote:"Keep learning."};
  const pages=layout.layoutStudentReport(draft);
  const text=pages.flatMap(page=>page.commands.filter(c=>c.type==="text").map(c=>c.text)).join(" ");
  assert.equal(pages.length,2);
  assert.doesNotMatch(text,/Unauthorized Arabic review|Not in scope|Arabic & Tajweed/);
  for(const phrase of ["Seerah & Tarbiyah","Leadership & Life Skills","Original teacher review","Sunnah tracker","Fardh tracker","Fajr","2/3","12 of 15 prayer entries marked complete","Rewards are not worship grades","Teamwork","Supports classmates","Mumina of the Week","Positive contribution"])assert.ok(text.includes(phrase),phrase);
  assert.ok(pages[0].commands.some(c=>c.type==="avatar"&&c.kind==="girl"));
  assert.equal(pages[0].commands.find(c=>c.type==="text"&&c.text==="Progress & achievements").y,111);
  const subtitle=pages[0].commands.find(c=>c.type==="text"&&c.text==="SIX-MONTH STUDENT REPORT");
  assert.ok(subtitle.y<111-23);
  assert.doesNotMatch(text,/80%|worship score|days logged|Log credit/);
  assert.match(text,/Build on your check-ins by choosing one small Sunnah habit/);
  assert.match(text,/Your Seerah & Tarbiyah teacher noted active participation/);
  assert.doesNotMatch(text,/recognised your proactive, supportive involvement/);
});
test("department banners distinguish reports, planners and levels without adding pages",async()=>{
  const source=await pdfLib.PDFDocument.create();
  source.addPage([595.28,841.89]).drawText("Original report page");
  source.addPage([841.89,595.28]).drawText("Original planner page");
  const bytes=await source.save(),sha256=createHash("sha256").update(bytes).digest("hex");
  const cases=[
    ["arabic-basic","arabic","report","LEARNING REPORT  |  BEGINNER",1],
    ["arabic-advanced","arabic","planner","NEXT-TERM PLANNER  |  ADVANCED",2],
    ["seerah-report","seerah","report","LEARNING REPORT",1],
    ["seerah-planner","seerah","planner","NEXT-TERM PLANNER",2],
    ["life-skills","life-skills","report","LEARNING REPORT",1],
    ["life-skills","life-skills","planner","NEXT-TERM PLANNER",2],
  ];
  for(const [packKey,theme,kind,subtitle,index] of cases){
    const result=await pdfLib.PDFDocument.load(await append.createDepartmentPrintPdf(bytes,{key:packKey+":"+kind,packKey,theme,kind,label:packs.printThemeLabels[theme],firstPage:index,lastPage:index,sha256},{finalPrint:true}));
    assert.equal(result.getPageCount(),1);
    const page=result.getPage(0),contents=page.node.Contents();
    assert.equal(page.getWidth()>page.getHeight(),index===2);
    const streams=Array.from({length:contents.size()},(_,i)=>Buffer.from(pdfLib.decodePDFRawStream(result.context.lookup(contents.get(i))).decode()).toString("ascii")).join("\n");
    const text=[...streams.matchAll(/<([0-9A-Fa-f]+)> Tj/g)].map(match=>Buffer.from(match[1],"hex").toString("latin1")).join("\n");
    assert.ok(text.includes(packs.printThemeLabels[theme]));
    assert.ok(text.includes(subtitle));
    assert.doesNotMatch(text,/CONTINUED|PRIVATE ADMIN DRAFT/);
    // Original source remains a vector XObject, with an independent banner.
    assert.match(streams,/\/EmbeddedPdfPage[^\s]* Do/);
  }
});
test("ZIP compiles each learner's matching departments in order without extra pages or draft marks",async()=>{
  const sources=new Map(), docs=[];
  for(const [key,landscapePages] of [
    ["arabic-shared-report",[false]],["arabic-shared-planner",[false]],
    ["seerah-report",[false,false]],["seerah-planner",[true]],["life-skills",[false,true]]
  ]){
    const pdf=await pdfLib.PDFDocument.create();
    for(const [i,landscape] of landscapePages.entries())pdf.addPage(landscape?[841.89,595.28]:[595.28,841.89]).drawText(key+" page "+(i+1));
    const bytes=await pdf.save(), sha256=createHash("sha256").update(bytes).digest("hex");
    sources.set(key,{sha256,contents:bytes});
    docs.push({packKey:key,fileName:key+".pdf",sha256,pageCount:landscapePages.length});
  }
  const main=await pdfLib.PDFDocument.create();main.addPage([595.28,900]).drawText("Individual report");main.addPage([595.28,900]).drawText("Individual report reverse");
  const source=await main.save();
  let documentReads=0;
  const db={termReportDocument:{findUnique:async({where})=>{documentReads++;return sources.get(where.campaignId_packKey.packKey);}}};
  const bundleDraft={...baseDraft,enrolledDepartments:["arabic","seerah","life-skills"],arabicPack:"shared"};
  const bundleFiles=packs.reportPrintFiles(bundleDraft,docs), seerahFiles=packs.reportPrintFiles(baseDraft,docs);
  const service=load("src/lib/student-reports/pakistan-print-pack.ts",{
    "node:crypto":{createHash},jszip:JSZip,"pdf-lib":pdfLib,"@/lib/db":{db},"./live-data":{},
    "./readiness":readiness,"./packs":packs,"./review-version":version,
    "./pdf":{createStudentReportPdf:draft=>{assert.equal(draft.draft,false);assert.equal(draft.draftWarnings,undefined);return source;}},
    "./append-packs":append,"./dua-gift":metadata,"./dua-gift-pdf":gift,"./print-approval":approval,
  });
  const workspace={campaign:{id:"campaign",term}};
  const items=[
    {id:"a",name:"Student A",draft:bundleDraft,files:bundleFiles,blockers:[]},
    {id:"b",name:"Student B",draft:{...baseDraft,student:{id:"b",name:"Student B"}},files:seerahFiles,blockers:[]},
    {id:"c",name:"Student C",draft:{...bundleDraft,student:{id:"c",name:"Student C"}},files:bundleFiles,blockers:[]},
  ];
  const zip=await JSZip.loadAsync(await service.createPakistanPrintZip(workspace,items,source));
  const entries=Object.keys(zip.files).filter(key=>!zip.files[key].dir);
  assert.equal(entries.length,9);
  for(const folder of ["01_Student-A","02_Student-B","03_Student-C"]){
    assert.deepEqual(entries.filter(entry=>entry.startsWith(folder+"/")),[
      folder+"/01_Individual_Report.pdf",folder+"/02_Combined_Departmental_Booklet.pdf"
    ]);
  }
  const booklet=async folder=>pdfLib.PDFDocument.load(await zip.file(folder+"/02_Combined_Departmental_Booklet.pdf").async("uint8array"));
  const all=await booklet("01_Student-A"),seerah=await booklet("02_Student-B"),other=await booklet("03_Student-C");
  assert.equal(all.getPageCount(),7);assert.equal(seerah.getPageCount(),3);assert.equal(other.getPageCount(),7);
  const landscape=doc=>doc.getPages().map(page=>page.getWidth()>page.getHeight());
  assert.deepEqual(landscape(all),[false,false,false,false,true,false,true]);
  assert.deepEqual(landscape(seerah),[false,false,true]);
  // The rendered PDF section headers are written as hex text in their page
  // content streams. Copying the pages must preserve these and the final footer.
  const headers=doc=>doc.getPages().map(page=>{
    const contents=page.node.Contents();
    let streamText="";
    for(let i=0;i<contents.size();i++){
      const raw=doc.context.lookup(contents.get(i));
      streamText+=Buffer.from(pdfLib.decodePDFRawStream(raw).decode()).toString("ascii");
    }
    return [...streamText.matchAll(/<([0-9A-Fa-f]+)> Tj/g)].map(match=>Buffer.from(match[1],"hex").toString("latin1")).join("\n");
  });
  const text= headers(all);
  const expected=[bundleFiles[0],bundleFiles[1],bundleFiles[2],bundleFiles[2],bundleFiles[3],bundleFiles[4],bundleFiles[4]];
  for(const [i,file] of expected.entries()){
    assert.ok(text[i].includes(packs.printThemeLabels[file.theme]));
    assert.ok(text[i].includes(file.kind==="report"?"LEARNING REPORT":file.kind==="planner"?"NEXT-TERM PLANNER":"REPORT & NEXT-TERM PLANNER"));
    assert.equal(text[i].includes("CONTINUED"),i===3||i===6);
    assert.ok(text[i].includes("GEN-M | DEPARTMENTAL LEARNING"));
    assert.doesNotMatch(text[i],/PRIVATE ADMIN DRAFT|FACULTY REVIEW DRAFT/);
  }
  assert.ok(headers(seerah).every(page=>page.includes("Seerah & Tarbiyah")&&!page.includes("Arabic & Tajweed")&&!page.includes("Leadership & Life Skills")));
  assert.ok(entries.includes("Dispatch/Gen-M_Pakistan_Dispatch_List.pdf"));
  assert.equal(createHash("sha256").update(await zip.file("Shared/"+metadata.DUA_GIFT_FILENAME).async("nodebuffer")).digest("hex"),metadata.DUA_GIFT_SHA256);
  const instructions=await zip.file("00_Print_Instructions.txt").async("string");
  assert.match(instructions,/print the original PDF files directly/);
  assert.match(instructions,/Do not open, convert or resave them in Microsoft Word/);
  assert.match(instructions,/Use A4 paper/);
  assert.match(instructions,/Print one complete sample pack/);
  assert.match(instructions,/print 3 copies/);
  assert.match(instructions,/3 combined departmental booklets: 17 printed sides/);
  assert.match(instructions,/Minimum standard-paper sheets for duplex booklets: 10/);
  assert.match(instructions,/Booklet page 3-4: Seerah & Tarbiyah \/ Learning report/);
  assert.equal(documentReads,5); // common sources and identical booklets reused
  const whole=await pdfLib.PDFDocument.load(await service.createReportGalleryPreview(workspace,items[0],"full"));
  assert.equal(whole.getPageCount(),11); // 2 individual + 7 departmental + 2 original dua pages
  assert.deepEqual(landscape(whole).slice(0,9),[false,false,false,false,false,false,true,false,true]);
  // Preview keeps the same academic page content and adds its private label.
  const academic=await pdfLib.PDFDocument.create();
  for(const page of await academic.copyPages(whole,[0,1,2,3,4,5,6,7,8]))academic.addPage(page);
  const previewText=headers(academic);
  assert.match(previewText[0],/Individual report/);
  for(const page of previewText)assert.match(page,/PRIVATE ADMIN PREVIEW - NOT FOR DISTRIBUTION/);
  assert.ok(previewText[2].includes("Arabic & Tajweed")&&previewText[2].includes("LEARNING REPORT"));
  const previewBooklet=await pdfLib.PDFDocument.load(await service.createReportGalleryPreview(workspace,items[1],"booklet"));
  assert.equal(previewBooklet.getPageCount(),3);
  assert.ok(headers(previewBooklet).every(page=>page.includes("PRIVATE ADMIN PREVIEW - NOT FOR DISTRIBUTION")&&page.includes("Seerah & Tarbiyah")&&!page.includes("Arabic & Tajweed")));
  const previewIndividual=await pdfLib.PDFDocument.load(await service.createReportGalleryPreview(workspace,items[0],"individual"));
  assert.equal(previewIndividual.getPageCount(),2);
  assert.ok(previewIndividual.getPages().every(page=>page.getHeight()===900));
  assert.match(instructions,/210 × 318 mm/);
  assert.match(headers(previewIndividual)[0],/PRIVATE ADMIN PREVIEW/);
  assert.equal(createHash("sha256").update(await service.createReportGalleryPreview(workspace,items[0],"dua")).digest("hex"),metadata.DUA_GIFT_SHA256);

  for(const path of entries.filter(path=>path.endsWith(".pdf"))){
    const result=await pdfLib.PDFDocument.load(await zip.file(path).async("uint8array"));
    assert.ok(result.getPageCount()>0);
  }
  await assert.rejects(service.validateDispatchPdf(new File(["not pdf"],"bad.pdf")));
  assert.equal((await service.validateDispatchPdf(new File([source],"dispatch.pdf"))).byteLength,source.length);
  await assert.rejects(service.createPakistanPrintZip(workspace,[{blockers:["missing"]}]));
});
test("preparation uses saved scope and rejects ineligible or stale review approvals",async()=>{
  const hash="a".repeat(64);
  const docs=["seerah-report","seerah-planner"].map(packKey=>({packKey,fileName:packKey+".pdf",sha256:hash,pageCount:1}));
  const workspace={campaign:{id:"campaign",term},learners:[{id:"a",name:"Fictional A",complete:true,coverage:[{department:"seerah",conflict:false}]}],documents:docs,quizKeys:["quiz"]};
  const selectedFiles=packs.reportPrintFiles(baseDraft,docs);
  const revision=version.reportRevision(baseDraft,selectedFiles);
  let reviewRevision="older",candidateReads=0;
  const db={
    termReportReviewer:{findMany:async()=>[{teacherUserId:"teacher"}]},
    teacherProfile:{findMany:async()=>[{userId:"teacher"}]},
    termReportFacultyReview:{findMany:async()=>[{studentId:"a",teacherUserId:"teacher",decision:"APPROVED",revision:reviewRevision}]},
  };
  const service=load("src/lib/student-reports/pakistan-print-pack.ts",{
    "node:crypto":{createHash},jszip:JSZip,"pdf-lib":pdfLib,"@/lib/db":{db},
    "./live-data":{loadQuizCandidates:async()=>{candidateReads++;return ["candidate"];},buildStudentDraft:async(w,id,keys,level,candidates)=>{assert.equal(w,workspace);assert.equal(id,"a");assert.deepEqual(keys,[]);assert.equal(level,undefined);assert.deepEqual(candidates,["candidate"]);return baseDraft;}},
    "./readiness":readiness,"./packs":packs,"./review-version":version,"./pdf":{},"./append-packs":append,"./dua-gift":metadata,"./dua-gift-pdf":gift,"./print-approval":approval,
  });
  assert.equal(await service.preparePrintSelection(workspace,["not-eligible"]),null);
  const stale=await service.preparePrintSelection(workspace,["a"]);
  assert.equal(stale[0].approved,0);assert.equal(stale[0].exceptions.length,1);
  reviewRevision=revision;
  const current=await service.preparePrintSelection(workspace,["a"]);
  assert.equal(current[0].approved,1);assert.equal(current[0].exceptions.length,0);
  assert.notEqual(stale[0].token,current[0].token);
  assert.equal(candidateReads,2);
});
test("download is admin-only, same-origin, requires confirmation and rejects stale versions",async()=>{
  let session=null,generated=0,blocked=false;
  const ok=approval.printReadiness(baseline);
  const route=load("src/app/admin/term-reporting/pakistan-print-pack/download/route.ts",{
    "@/lib/auth/session":{getCurrentSession:async()=>session},
    "@/lib/student-reports/live-data":{loadReportWorkspace:async()=>({campaign:{id:"campaign"}})},
    "@/lib/student-reports/pakistan-print-pack":{preparePrintSelection:async()=>[blocked?{...ok,blockers:["changed"]}:ok],createPakistanPrintZip:async()=>{generated++;return Buffer.from("archive");}},
    "@/lib/student-reports/print-approval":approval,
  });
  const req=(options={})=>{
    const data=new FormData();
    data.set("campaign","campaign");data.append("student","a");data.append("token",options.token??ok.token);
    if(options.approve!==false)data.set("approve","yes");
    return new Request("https://genmumin.com/admin/term-reporting/pakistan-print-pack/download",{method:"POST",headers:{origin:options.origin??"https://genmumin.com"},body:data});
  };
  for(const user of [null,{role:"TEACHER",status:"ACTIVE"},{role:"PARENT",status:"ACTIVE"},{role:"STUDENT",status:"ACTIVE"},{role:"ADMIN",status:"INACTIVE"}]){
    session=user?{user}:null;assert.equal((await route.POST(req())).status,403);
  }
  session={user:{role:"ADMIN",status:"ACTIVE"}};
  assert.equal((await route.POST(req({origin:"https://other.example"}))).status,403);
  assert.equal((await route.POST(req({approve:false}))).status,400);
  assert.equal((await route.POST(req({token:"a".repeat(64)}))).status,409);
  blocked=true;assert.equal((await route.POST(req())).status,409);
  assert.equal(generated,0);
  blocked=false;const response=await route.POST(req());
  assert.equal(response.status,200);
  assert.equal(response.headers.get("content-type"),"application/zip");
  assert.match(response.headers.get("cache-control"),/private, no-store/);
  assert.match(response.headers.get("content-disposition"),/^attachment;/);
  assert.equal(generated,1);
});

test("gallery preview is active-admin only, scoped to a student and exact revision",async()=>{
  let session=null,renders=0,revision="a".repeat(64),missing=false;
  const route=load("src/app/admin/term-reporting/report-gallery/pdf/route.ts",{
    "@/lib/auth/session":{getCurrentSession:async()=>session},
    "@/lib/student-reports/live-data":{loadReportWorkspace:async campaign=>campaign==="campaign"?{campaign:{id:campaign}}:null},
    "@/lib/student-reports/pakistan-print-pack":{
      isReportGalleryView:value=>["full","individual","booklet","dua"].includes(value),
      preparePrintSelection:async(workspace,ids)=>missing||ids[0]!=="student"?null:[{id:"student",revision}],
      createReportGalleryPreview:async(workspace,item,view)=>{renders++;assert.equal(view,"full");assert.equal(item.id,"student");return new Uint8Array([1,2,3]);},
    },
  });
  const req=(params={})=>new Request("https://genmumin.com/admin/term-reporting/report-gallery/pdf?"+new URLSearchParams({campaign:"campaign",student:"student",view:"full",revision,...params}));
  for(const user of [null,{role:"TEACHER",status:"ACTIVE"},{role:"PARENT",status:"ACTIVE"},{role:"STUDENT",status:"ACTIVE"},{role:"ADMIN",status:"INACTIVE"}]){
    session=user?{user}:null;assert.equal((await route.GET(req())).status,403);
  }
  session={user:{role:"ADMIN",status:"ACTIVE"}};
  assert.equal((await route.GET(req({view:"unmarked"}))).status,400);
  assert.equal((await route.GET(req({revision:"b".repeat(64)}))).status,409);
  assert.equal((await route.GET(req({student:"not-eligible"}))).status,404);
  missing=true;assert.equal((await route.GET(req())).status,404);missing=false;
  assert.equal(renders,0);
  const response=await route.GET(req({download:"1",finalPrint:"1"}));
  assert.equal(response.status,200);
  assert.match(response.headers.get("content-disposition"),/^inline;/);
  assert.match(response.headers.get("cache-control"),/private, no-store/);
  assert.equal(response.headers.get("x-frame-options"),"SAMEORIGIN");
  assert.equal(renders,1);
  const dashboard=readFileSync("src/components/admin/student-reports/ReportWorkspace.tsx","utf8");
  assert.match(dashboard,/All Student Reports Preview/);
  const gallery=readFileSync("src/app/admin/term-reporting/report-gallery/page.tsx","utf8");
  assert.match(gallery,/workspace.learners.filter/);
  assert.match(gallery,/Whole report pack/);
  assert.match(gallery,/Departmental booklet/);
});


test("layout preflight handles every programme combination, sparse records and dense feedback",()=>{
  const metrics=load("src/lib/student-reports/font-metrics.ts");
  const unicode=load("src/lib/student-reports/unicode-metrics.ts");
  const reportText=load("src/lib/student-reports/report-text.ts",{"./font-metrics":metrics,"./unicode-metrics":unicode});
  const layout=load("src/lib/student-reports/layout.ts",{"./model":model,"./report-text":reportText});
  const departments=["arabic","seerah","life-skills"];
  const phrase="This learner demonstrates thoughtful participation and a developing understanding of classroom learning. Continue to practise and reflect. ";
  const names=["Abubakar Sadique","Mehran Raziq","Javeria Khuram"];
  let cases=0, totalPages=0;
  for(let mask=1;mask<8;mask++)for(const length of [0,1,3,6,12,25,65])for(let variant=0;variant<4;variant++){
    const enrolled=departments.filter((_,i)=>mask&(1<<i));
    const draft={...baseDraft,draft:variant===1,student:{name:variant===2?"Fictional Muhammad Abdul Rahman Abdullah Al Hashimi Siddiqui":"Fictional Maryam Ahmad",avatar:variant%2?"boy":"girl",assignedArabicClass:"Abdul Badee • Beginner / Basic Arabic"},term:{label:"Term",header:"May – December 2026",reportingPeriod:"18 May 2026 to 20 Dec 2026"},enrolledDepartments:enrolled,
      evaluations:variant===0?[]:enrolled.map((department,i)=>({department,departmentLabel:packs.printThemeLabels[department],teacherName:names[departments.indexOf(department)],character:"Consistently demonstrated",development:"Good progress",community:"Actively participates",homework:"Good quality and effort",...(i===0?{homeworkPercentage:90,homeworkBasis:"TEACHER_RUBRIC"}:{}),remarks:phrase.repeat(i===0?length:Math.max(1,Math.ceil(length/3)))})),
      assessments:variant===0?[]:enrolled.map(department=>({department,label:packs.printThemeLabels[department],obtainedMarks:20,maximumMarks:25,evidence:variant===2?("Assessment and verified class exercise\n20 Dec 2026\n").repeat(Math.max(1,length)):"Verified quiz result"})),
      homeworkSubmittedCount:variant===0?undefined:7,community:variant===0?{}:{qabilaName:"Qabila Banu Hashim",role:"Member",netPoints:1240,contributions:["Class joining credits","Quiz credits","Homework credits","Sunnah tracker","Fardh tracker","Community credits","Recognition credits"].map((label,i)=>({category:label,label,points:i*175})),badges:Array.from({length:variant===2?7:2},(_,i)=>({title:"Community & Character Development Achievement "+i,reason:variant===2?phrase.repeat(i%3):undefined})),weeklyRecognition:Array.from({length:variant===3?4:1},()=>({title:"Mumin of the Week",reason:variant===3?phrase.repeat(Math.min(15,length)):"Positive contribution"})),sunnah:{recordedDays:8,recordedPoints:210,submissionCredit:40,taskCredit:170},fardh:{recordedDays:10,recordedPoints:390,markedComplete:43,recordedOpportunities:50,prayers:["Fajr","Dhuhr","Asr","Maghrib","Isha"].map(prayer=>({prayer,markedComplete:8,recorded:10}))},participation:{classEvents:4,communityChatDays:2}},
      plannerPeriod:"January–June",communityPlanner:[{month:"January–February",topic:"Qabila teamwork, responsibility and personal routines."},{month:"March–April",topic:"Cooperation, service and peer support."},{month:"May–June",topic:"Reflection, leadership and celebrating individual progress."}]};
    if(variant===3)draft.evaluations.push(...draft.evaluations.slice(0,1));
    const pages=layout.layoutStudentReport(draft);
    assert.deepEqual(layout.auditReportLayout(pages),[],JSON.stringify({mask,length,variant}));
    assert.equal(pages.length,2);
    assert.equal(pages[0].height,pages[1].height);
    const text=pages.flatMap(page=>page.commands.filter(c=>c.type==="text").map(c=>c.text)).join(" ");
    assert.match(text,/Community Building roadmap/);
    assert.equal(text.split("This learner").length-1,draft.evaluations.reduce((sum,e)=>sum+e.remarks.split("This learner").length-1,0)+(draft.community.badges??[]).reduce((sum,b)=>sum+(b.reason?.split("This learner").length??1)-1,0)+(draft.community.weeklyRecognition??[]).reduce((sum,a)=>sum+(a.reason?.split("This learner").length??1)-1,0));
    cases++;totalPages+=pages.length;
  }
  assert.equal(cases,196);
  assert.equal(totalPages,392);
  // Fails closed on a real coordinate collision or out-of-bounds content.
  const command={type:"text",text:"Overlapping content",x:35,y:200,size:10,font:"regular",color:"#000"};
  assert.ok(layout.auditReportLayout([{section:"academic",sectionStarts:["academic"],commands:[command,{...command,y:201}]}]).some(issue=>issue.kind==="foreground overlap"));
  assert.ok(layout.auditReportLayout([{section:"academic",sectionStarts:["academic"],commands:[{...command,x:590}]}]).some(issue=>issue.kind==="outside report page"));
});
