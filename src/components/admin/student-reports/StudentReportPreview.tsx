import Link from "next/link";
import { Download, FileText, Printer, ExternalLink } from "lucide-react";

const pdfPath = "/admin/term-reporting/demo-report";
const action = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-[#22304a] transition hover:bg-slate-50";

export function StudentReportPreview() {
  return <section className="space-y-4 rounded-2xl border bg-white p-4 sm:p-6" aria-labelledby="student-report-preview-heading">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 id="student-report-preview-heading" className="flex items-center gap-2 text-xl font-bold"><FileText className="h-5 w-5" aria-hidden />Report Template Preview</h2>
        <p className="mt-1 text-sm text-slate-600">Six-Month Student Report · 3 A4 pages</p>
      </div>
      <span className="rounded-full bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900">DEMO · FICTIONAL LEARNER</span>
    </div>
    <p className="rounded-xl border border-amber-200 bg-[#fff9e8] p-3 text-sm text-[#223840]">All names, marks, tracker entries and recognition values are illustrative. No actual student reports have been generated or published. Approved departmental documents will be attached in the next phase.</p>
    <div className="flex flex-wrap gap-2">
      <a className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#214b4b] px-4 py-2 text-sm font-semibold text-white hover:bg-[#183c3c]" href={pdfPath + "?download=1"} download><Download className="h-4 w-4" aria-hidden />Download Demo PDF</a>
      <Link prefetch={false} href={pdfPath + "?print=1"} target="_blank" rel="noopener" className={action}><Printer className="h-4 w-4" aria-hidden />Print A4</Link>
      <Link prefetch={false} href={pdfPath} target="_blank" rel="noopener" className={action}><ExternalLink className="h-4 w-4" aria-hidden />Open full preview</Link>
    </div>
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
      <iframe title="Gen-M Six-Month Student Report, fictional demonstration, three A4 pages" src={pdfPath + "#view=FitH&toolbar=1"} className="block h-[75vh] min-h-[520px] w-full border-0" />
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
      <p>Use the PDF viewer to navigate pages. If your browser does not embed PDFs, open the full preview.</p>
      <p>Print at A4, portrait, actual size.</p>
    </div>
  </section>;
}
