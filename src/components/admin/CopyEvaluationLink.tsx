"use client";

import { useState } from "react";
import { teacherEvaluationPath } from "@/lib/term-evaluations/questionnaire";

export function CopyEvaluationLink() {
  const [notice, setNotice] = useState("");
  return <div className="space-y-1"><button type="button" className="rounded-xl border bg-white px-4 py-2 font-semibold" onClick={async () => {
    const url = new URL(teacherEvaluationPath, window.location.origin).href;
    try { await navigator.clipboard.writeText(url); setNotice("Link copied."); }
    catch { setNotice(url); }
  }}>Copy teacher link</button><p role="status" className="break-all text-sm">{notice}</p></div>;
}
