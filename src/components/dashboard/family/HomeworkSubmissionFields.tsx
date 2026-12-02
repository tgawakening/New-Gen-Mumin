"use client";
import type { HomeworkAttachment } from "@/lib/homework/attachments";
import { useState } from "react";

export function HomeworkSubmissionFields({ answer = "", hasAttachment = false, attachments = [], canRemove = true }: { answer?: string; hasAttachment?: boolean; attachments?: HomeworkAttachment[]; canRemove?: boolean }) {
  const [text, setText] = useState(answer);
  const [file, setFile] = useState(false);
  const [removed, setRemoved] = useState<string[]>([]);
  const remaining = attachments.length ? attachments.some(file => !removed.includes(file.url)) : hasAttachment;
  return <>
    {attachments.length > 0 && <div><p className="font-semibold">Submitted files ({attachments.length})</p><ul className="grid gap-2">{attachments.map(file => <li key={file.url} className="flex flex-wrap items-center gap-3">
      <a href={file.url} target="_blank" rel="noopener noreferrer" className={`min-w-0 break-all py-2 underline ${removed.includes(file.url) ? "line-through opacity-60" : ""}`}>{file.name}</a>
      {canRemove && <button type="button" className="min-h-11 rounded-xl border px-3 font-semibold" onClick={() => setRemoved(list => list.includes(file.url) ? list.filter(url => url !== file.url) : [...list, file.url])}>{removed.includes(file.url) ? "Undo removal" : "Remove file"}</button>}
      {removed.includes(file.url) && <input type="hidden" name="removeAttachmentUrl" value={file.url} />}
    </li>)}</ul><p className="text-xs text-[#617184]">{canRemove ? "Save with Update submission to remove selected files from this task. Original stored files are retained." : "Reviewed files are kept with your teacher’s assessment. Ask your teacher if a file needs removing."}</p></div>}

    <label className="grid gap-2 text-sm font-semibold text-[#22304a]">Your answer / notes
      <textarea name="submissionText" rows={3} value={text} onChange={(event) => setText(event.target.value)} required={!file && !remaining} className="rounded-2xl border border-[#d8e3ed] px-4 py-3 text-sm" placeholder="Write your answer or upload your completed homework below." />
    </label>
    <label className="grid gap-2 text-sm font-semibold text-[#22304a]">Add homework files
      <input name="submissionFile" type="file" multiple onChange={(event) => setFile(Boolean(event.target.files?.length))} required={!text.trim() && !remaining} accept="image/*,video/*,audio/*,.pdf,.ppt,.pptx,.doc,.docx,.txt" className="min-w-0 text-sm file:mr-3 file:rounded-full file:border-0 file:bg-[#22304a] file:px-4 file:py-2 file:text-sm file:font-semibold file:text-white" />
      <span className="text-xs font-normal text-[#617184]">Select up to 10 files at once, or submit each part separately. New uploads are added to your homework; previously submitted files stay attached.</span>
    </label>
  </>;
}
