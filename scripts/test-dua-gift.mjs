import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { createHash } from "node:crypto";
import vm from "node:vm";
import test from "node:test";
import { PDFDocument } from "pdf-lib";

function load(path, dependencies = {}) {
  const exports = {};
  const names = [];
  const source = stripTypeScriptTypes(readFileSync(path, "utf8"), {mode:"transform"})
    .replace(/^import\s+\{([^}]+)\}\s+from\s+["']([^"']+)["'];?$/gm, (_, bindings, name) => 'const {' + bindings + '} = require(' + JSON.stringify(name) + ');')
    .replace(/^export\s+(async function|function|const)\s+(\w+)/gm, (_, kind, name) => {names.push(name);return kind+" "+name;})
    +"\n"+names.map(name=>"exports."+name+" = "+name+";").join("\n");
  vm.runInNewContext(source,{exports,Buffer,URL,URLSearchParams,Request,Response,Uint8Array,require:name=>{
    if(!(name in dependencies))throw Error("Unexpected dependency "+name);
    return dependencies[name];
  }});
  return exports;
}
const metadata=load("src/lib/student-reports/dua-gift.ts");
const asset=load("src/lib/student-reports/dua-gift-pdf.ts",{"node:crypto":{createHash},"./dua-gift":metadata});
const term={startDate:new Date("2026-05-18T00:00:00Z"),endDate:new Date("2026-12-20T00:00:00Z")};
const next={startDate:new Date("2027-01-05T00:00:00Z"),endDate:new Date("2027-06-30T00:00:00Z")};

test("original gift is an unchanged two-page portrait A4 PDF",async()=>{
  const bytes=asset.originalDuaGiftPdf();
  assert.equal(createHash("sha256").update(bytes).digest("hex"),metadata.DUA_GIFT_SHA256);
  const doc=await PDFDocument.load(bytes);
  assert.equal(doc.getPageCount(),2);
  for(const page of doc.getPages()){
    assert.ok(Math.abs(page.getWidth()-595.276)<.05);
    assert.ok(Math.abs(page.getHeight()-841.89)<.05);
    assert.equal(page.getRotation().angle,0);
  }
});

test("gift is term-specific and independent of learner or programme",()=>{
  const gift=metadata.duaGiftAttachment("campaign",term);
  assert.equal(gift.pages,2);
  assert.equal(gift.pdfPath,"/api/term-reporting/dua-gift?campaign=campaign");
  assert.equal(metadata.duaGiftAttachment("next",next),undefined);
  assert.equal(metadata.isDuaGiftTerm({...term,endDate:next.endDate}),false);
  assert.equal(metadata.isDuaGiftTerm({startDate:new Date("2026-05-17T19:00:00Z"),endDate:new Date("2026-12-19T19:00:00Z")}),true);
});

test("download requires active admin or granted teacher and exact campaign term",async()=>{
  let session=null,grant=false,reads=0;
  const route=load("src/app/api/term-reporting/dua-gift/route.ts",{
    "@/lib/auth/session":{getCurrentSession:async()=>session},
    "@/lib/db":{db:{termEvaluationCampaign:{findUnique:async({where})=>{reads++;return where.id==="campaign"?{term}:where.id==="next"?{term:next}:null;}}}},
    "@/lib/student-reports/faculty-review":{facultyReviewAccess:async()=>grant},
    "@/lib/student-reports/dua-gift":metadata,
    "@/lib/student-reports/dua-gift-pdf":asset,
  });
  const req=(suffix="campaign=campaign")=>new Request("https://genmumin.com/api/term-reporting/dua-gift?"+suffix);
  for(const user of [null,{role:"PARENT",status:"ACTIVE"},{role:"STUDENT",status:"ACTIVE"},{role:"ADMIN",status:"INACTIVE"},{role:"TEACHER",status:"ACTIVE"}]){
    session=user?{user:{id:"user",...user}}:null;
    assert.equal((await route.GET(req())).status,403);
  }
  assert.equal(reads,0);
  session={user:{id:"teacher",role:"TEACHER",status:"ACTIVE"}};grant=true;
  const inline=await route.GET(req());
  assert.equal(inline.status,200);
  assert.equal(inline.headers.get("content-type"),"application/pdf");
  assert.match(inline.headers.get("content-disposition"),/^inline;/);
  assert.equal(createHash("sha256").update(Buffer.from(await inline.arrayBuffer())).digest("hex"),metadata.DUA_GIFT_SHA256);
  session={user:{id:"admin",role:"ADMIN",status:"ACTIVE"}};
  const download=await route.GET(req("campaign=campaign&download=1"));
  assert.equal(download.status,200);
  assert.equal(download.headers.get("content-disposition"),'attachment; filename="'+metadata.DUA_GIFT_FILENAME+'"');
  assert.match(download.headers.get("cache-control"),/private, no-store/);
  assert.equal((await route.GET(req("campaign=next"))).status,404);
  assert.equal((await route.GET(req("campaign=missing"))).status,404);
  assert.equal((await route.GET(req(""))).status,403);
});

test("the same gift is discoverable from individual admin and faculty previews and bulk printing",()=>{
  for(const path of ["src/app/admin/term-reporting/student-draft/page.tsx","src/app/teacher/report-review/page.tsx"]){
    const source=readFileSync(path,"utf8");
    assert.match(source,/sharedAttachment=\{duaGiftAttachment\(workspace\.campaign\.id,workspace\.campaign\.term\)\}/);
  }
  const workspace=readFileSync("src/components/admin/student-reports/ReportWorkspace.tsx","utf8");
  assert.match(workspace,/Download shared print file/);
  const preview=readFileSync("src/components/admin/student-reports/PrintPackPreview.tsx","utf8");
  assert.match(preview,/Shared print attachment/);
  assert.match(preview,/flip on the long edge/);
  assert.match(preview,/selectedGift\?\.pdfPath/);
});
