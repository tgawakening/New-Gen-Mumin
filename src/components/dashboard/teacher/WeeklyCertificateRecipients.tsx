"use client";

import { useState } from "react";

type Student = { id: string; name: string };
export function WeeklyCertificateRecipients({ students }: { students: Student[] }) {
  const [rows, setRows] = useState([{ key: 0, id: "", name: "" }]);
  const [nextKey, setNextKey] = useState(1);
  const [expanded, setExpanded] = useState(true);
  return <fieldset onInvalidCapture={() => setExpanded(true)} className="rounded-2xl border border-[#d8e3ed] bg-[#f8fafc] p-4 lg:col-span-2">
    <legend className="px-2 text-sm font-bold text-[#22304a]">Certificate recipients</legend>
    <button type="button" onClick={() => setExpanded(!expanded || rows.some(row => !row.id || !row.name.trim()))} aria-expanded={expanded} aria-controls="weekly-certificate-children" className="flex min-h-11 w-full items-center justify-between gap-3 text-left text-sm font-semibold text-[#22304a]">
      <span>{rows.length === 1 ? "One child" : `${rows.length} children · shared certificate`}<span className="mt-1 block text-xs font-normal text-[#617184]">{rows.filter(row => row.id).map(row => row.name).join(", ") || "Choose children and edit their printed names"}</span></span><span>{expanded ? "Collapse −" : "Edit +"}</span>
    </button>
    {rows.length > 1 && <label className="mt-3 grid gap-1 text-sm font-semibold text-[#22304a]">Group / class name (optional)
      <input name="groupName" maxLength={80} placeholder="e.g. Badr Class" className="min-h-11 rounded-xl border border-[#d8e3ed] bg-white p-3 text-base font-normal" />
      <span className="text-xs font-normal text-[#617184]">Shown as the main name, with the children listed alphabetically below.</span>
    </label>}
    <div id="weekly-certificate-children" hidden={!expanded} className="mt-3 space-y-3">
      {rows.map((row, index) => <div key={row.key} className="grid gap-2 rounded-xl border border-[#dce4ed] bg-white p-3 sm:grid-cols-[1fr_1fr_auto]">
        <label className="grid gap-1 text-xs font-semibold text-[#22304a]">Child {index + 1}
          <select name="recipientStudentId" required value={row.id} onChange={event => { const student = students.find(student => student.id === event.target.value); setRows(rows.map(item => item.key === row.key ? { ...item, id: student?.id || "", name: student?.name || "" } : item)); }} className="min-h-11 min-w-0 rounded-xl border border-[#d8e3ed] bg-white p-2 text-base font-normal"><option value="">Choose student</option>{students.map(student => <option key={student.id} value={student.id} disabled={rows.some(item => item.key !== row.key && item.id === student.id)}>{student.name}</option>)}</select>
        </label>
        <label className="grid gap-1 text-xs font-semibold text-[#22304a]">Printed name
          <input name="recipientDisplayName" required maxLength={80} value={row.name} onChange={event => setRows(rows.map(item => item.key === row.key ? { ...item, name: event.target.value } : item))} className="min-h-11 min-w-0 rounded-xl border border-[#d8e3ed] p-2 text-base font-normal" />
        </label>
        {rows.length > 1 && <button type="button" aria-label={`Remove child ${index + 1}`} onClick={() => setRows(rows.filter(item => item.key !== row.key))} className="min-h-11 self-end rounded-xl border px-3 text-sm text-[#a03b3b]">Remove</button>}
      </div>)}
      {rows.length < Math.min(20, students.length) && <button type="button" onClick={() => { setRows([...rows, { key: nextKey, id: "", name: "" }]); setNextKey(nextKey + 1); }} className="min-h-11 rounded-full border border-[#d8a657] px-4 text-sm font-semibold text-[#22304a]">+ Add another child</button>}
      <p className="text-xs leading-5 text-[#617184]">One certificate for all selected children. Edit printed names here without changing profiles. Keep names within 170 characters combined. The existing 150-point bonus is shared across recipients; every family can open the certificate.</p>
    </div>
  </fieldset>;
}
