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
test("ZIP has separate student folders, correct class files, one original dua, and optional dispatch PDF",async()=>{
  const pdf=await pdfLib.PDFDocument.create();pdf.addPage([595.28,841.89]).drawText("Class curriculum");
  const source=await pdf.save(), hash=createHash("sha256").update(source).digest("hex");
  let documentReads=0;
  const db={termReportDocument:{findUnique:async()=>{documentReads++;return {sha256:hash,contents:source};}}};
  const demoFiles=files.map(file=>({...file,sha256:hash}));
  const service=load("src/lib/student-reports/pakistan-print-pack.ts",{
    "node:crypto":{createHash},jszip:JSZip,"pdf-lib":pdfLib,"@/lib/db":{db},"./live-data":{},
    "./readiness":readiness,"./packs":packs,"./review-version":version,
    "./pdf":{createStudentReportPdf:draft=>{assert.equal(draft.draft,false);assert.equal(draft.draftWarnings,undefined);return source;}},
    "./append-packs":append,"./dua-gift":metadata,"./dua-gift-pdf":gift,"./print-approval":approval,
  });
  const workspace={campaign:{id:"campaign",term}};
  const zipBytes=await service.createPakistanPrintZip(workspace,[{id:"a",name:"Student A",draft:baseDraft,files:demoFiles,blockers:[]},{id:"b",name:"Student B",draft:{...baseDraft,student:{id:"b",name:"Student B"}},files:[],blockers:[]}],source);
  const zip=await JSZip.loadAsync(zipBytes);
  const entries=Object.keys(zip.files).filter(key=>!zip.files[key].dir);
  assert.equal(entries.length,7);
  assert.ok(entries.includes("01_Student-A/01_Individual_Report.pdf"));
  assert.ok(entries.includes("01_Student-A/02_seerah-report-report.pdf"));
  assert.ok(entries.includes("01_Student-A/03_seerah-planner-planner.pdf"));
  assert.ok(entries.includes("02_Student-B/01_Individual_Report.pdf"));
  assert.ok(!entries.some(entry=>entry.startsWith("02_Student-B/02_")));
  assert.ok(entries.includes("Dispatch/Gen-M_Pakistan_Dispatch_List.pdf"));
  assert.equal(createHash("sha256").update(await zip.file("Shared/"+metadata.DUA_GIFT_FILENAME).async("nodebuffer")).digest("hex"),metadata.DUA_GIFT_SHA256);
  assert.match(await zip.file("00_Print_Instructions.txt").async("string"),/print 2 copies/);
  assert.equal(documentReads,2);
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
