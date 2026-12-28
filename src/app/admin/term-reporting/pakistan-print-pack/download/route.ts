import { getCurrentSession } from "@/lib/auth/session";
import { loadReportWorkspace } from "@/lib/student-reports/live-data";
import { preparePrintSelection, createPakistanPrintZip, validateDispatchPdf } from "@/lib/student-reports/pakistan-print-pack";
import { printSelection, printApprovalAllowed, MAX_DISPATCH_BYTES } from "@/lib/student-reports/print-approval";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const noStore={"Cache-Control":"private, no-store, max-age=0","X-Content-Type-Options":"nosniff"};
const error=(message:string,status:number)=>new Response(message,{status,headers:noStore});

export async function POST(request:Request){
  const session=await getCurrentSession();
  if(session?.user.role!=="ADMIN"||session.user.status!=="ACTIVE")return error("Administrator sign-in required.",403);
  // Only a first-party browser form may authorize a private print download.
  const origin=request.headers.get("origin");
  if(!origin || !(origin===new URL(request.url).origin || origin==="https://genmumin.com" || origin==="https://www.genmumin.com") || request.headers.get("sec-fetch-site")==="cross-site")return error("Invalid form origin.",403);
  const length=Number(request.headers.get("content-length")??"0");
  if(length>MAX_DISPATCH_BYTES+128*1024)return error("Dispatch attachment too large.",413);
  try{
    const form=await request.formData();
    const campaign=form.get("campaign"), ids=printSelection(form.getAll("student"));
    const tokens=form.getAll("token");
    if(typeof campaign!=="string"||!campaign||!ids||tokens.length!==ids.length||tokens.some(token=>typeof token!=="string"||! /^[a-f0-9]{64}$/.test(token)))return error("Invalid print selection.",400);
    if(form.get("approve")!=="yes")return error("Final administrator approval required.",400);
    let dispatch:Uint8Array|undefined;
    const file=form.get("dispatch");
    if(file&&typeof file!=="string"&&file.size){
      if(form.get("dispatchConfirmed")!=="yes")return error("Confirm the private dispatch list before exporting.",400);
      try{dispatch=await validateDispatchPdf(file);}catch{return error("Upload a valid dispatch PDF up to 2 MB and 10 pages.",400);}
    }
    const workspace=await loadReportWorkspace(campaign);
    if(!workspace)return error("Campaign not found.",404);
    const items=await preparePrintSelection(workspace,ids);
    if(!items)return error("Some learners are no longer eligible. Reopen the selection.",409);
    if(!printApprovalAllowed(items,tokens,true,form.get("acceptExceptions")==="yes"))return error("Reports or review decisions changed, approval is incomplete, or a report is blocked. Reopen the print pack and review the current versions.",409);
    const zip=await createPakistanPrintZip(workspace,items,dispatch);
    return new Response(new Uint8Array(zip),{headers:{...noStore,"Content-Type":"application/zip","Content-Disposition":'attachment; filename="Gen-M_Pakistan_Print_Pack.zip"'}});
  }catch{
    // Never log student names, report contents, reviewer notes or addresses.
    return error("Unable to prepare the print pack. Check the report documents and try a smaller selection. No reports were published.",500);
  }
}
