"use client";
import type { HomeworkAttachment } from "@/lib/homework/attachments";
import { HomeworkFilePicker } from "@/components/dashboard/HomeworkWorkflowForm";
import { useState } from "react";

export function HomeworkSubmissionFields({ answer = "", attachments = [], canRemove = true }: { answer?: string; hasAttachment?: boolean; attachments?: HomeworkAttachment[]; canRemove?: boolean }) {
  const [text, setText] = useState(answer);
  const [removed, setRemoved] = useState<string[]>([]);
  return <>
    {attachments.length > 0 && <div><p className="font-semibold">Submitted files ({attachments.length})</p><ul className="grid gap-2">{attachments.map(file => <li key={file.url} className="flex flex-wrap items-center gap-3">
      <a href={file.url} target="_blank" rel="noopener noreferrer" className={`min-w-0 break-all py-2 underline ${removed.includes(file.url) ? "line-through opacity-60" : ""}`}>{file.name}</a>
      {canRemove && <button type="button" className="min-h-11 rounded-xl border px-3 font-semibold" onClick={() => setRemoved(list => list.includes(file.url) ? list.filter(url => url !== file.url) : [...list, file.url])}>{removed.includes(file.url) ? "Undo removal" : "Remove file"}</button>}
      {removed.includes(file.url) && <input type="hidden" name="removeAttachmentUrl" value={file.url} />}
    </li>)}</ul><p className="text-xs text-[#617184]">{canRemove ? "Save with Update submission to remove selected files from this task. Original stored files are retained." : "Reviewed files are kept with your teacher’s assessment. Ask your teacher if a file needs removing."}</p></div>}

    <label className="grid gap-2 text-sm font-semibold text-[#22304a]">Your answer / notes
      <textarea name="submissionText" rows={3} value={text} onChange={(event) => setText(event.target.value)} className="rounded-2xl border border-[#d8e3ed] px-4 py-3 text-base" placeholder="Write your answer or upload your completed homework below." />
    </label>
    <p className="text-xs text-[#617184]">Write an answer, attach files, or do both. New files are added to your existing submission.</p>
    <HomeworkFilePicker name="submissionFile" label="Add completed homework files (optional)" />
  </>;
}
