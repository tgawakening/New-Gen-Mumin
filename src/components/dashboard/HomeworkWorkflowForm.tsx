'use client';
import { createContext, useContext, useEffect, useRef, useState, useTransition, type ReactNode, type FormEvent } from 'react';
import { HOMEWORK_FILE_ACCEPT, validateHomeworkFiles, isHomeworkRedirect, type HomeworkActionResult } from '@/lib/homework/upload-policy';
type Selection = Record<string, File[]>;
type Queue = {
    files: Selection;
    set: (name: string, files: File[]) => void;
};
const FilesContext = createContext<Queue | null>(null);
const fileKey = (name: string, file: File) => `${name}:${file.name}:${file.size}:${file.lastModified}`;
async function uploadFile(form: FormData, file: File, onProgress: (percent: number) => void) {
    const body = new FormData();
    for (const key of ['assignmentId', 'childId', 'programId', 'taskId', 'uploadDraftId']) {
        const value = form.get(key);
        if (typeof value === 'string')
            body.set(key, value);
    }
    body.set('file', file);
    return new Promise<string>((resolve, reject) => { const request = new XMLHttpRequest(); request.open('POST', '/api/homework/uploads'); request.timeout = 90000; request.upload.onprogress = event => { if (event.lengthComputable)
        onProgress(Math.round(100 * event.loaded / event.total)); }; request.onerror = () => reject(Error('Connection interrupted. Retry; completed uploads are kept.')); request.ontimeout = () => reject(Error('This file took too long. Retry it or use a smaller file; completed uploads are kept.')); request.onload = () => { let data: {
        receipt?: string;
        error?: string;
    } = {}; try {
        data = JSON.parse(request.responseText);
    }
    catch { } if (request.status >= 200 && request.status < 300 && data.receipt)
        resolve(data.receipt);
    else
        reject(Error(data.error || (request.status === 413 ? 'This upload is too large. Use a smaller file.' : 'This file could not upload. Retry; your form is kept.'))); }; request.send(body); });
}
export function HomeworkWorkflowForm({ action, children, className, formId }: {
    action: (form: FormData) => Promise<HomeworkActionResult>;
    children: ReactNode;
    className?: string;
    formId?: string;
}) {
    const [files, setFiles] = useState<Selection>({}), [error, setError] = useState(''), [status, setStatus] = useState(''), [pending, startTransition] = useTransition();
    const busy = useRef(false), receipts = useRef(new Map<string, string>());
    const errorPanel = useRef<HTMLParagraphElement>(null);
    useEffect(() => { if (error) errorPanel.current?.focus(); }, [error]);
    useEffect(() => { if (!pending)
        return; const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; }; window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn); }, [pending]);
    const set = (name: string, next: File[]) => { const allowed = new Set(next.map(file => fileKey(name, file))); for (const key of receipts.current.keys())
        if (key.startsWith(name + ':') && !allowed.has(key))
            receipts.current.delete(key); setFiles(previous => ({ ...previous, [name]: next })); setError(''); };
    const submit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (busy.current)
            return;
        const form = new FormData(event.currentTarget);
        form.set('_enhanced', '1');
        busy.current = true;
        setError('');
        startTransition(async () => {
            try {
                const selected = Object.entries(files).flatMap(([name, list]) => list.map(file => ({ name, file })));
                validateHomeworkFiles(selected.map(item => item.file));
                for (const [index, { name, file }] of selected.entries()) {
                    const key = fileKey(name, file);
                    let receipt = receipts.current.get(key);
                    if (!receipt) {
                        setStatus(`Uploading ${index + 1} of ${selected.length}: ${file.name}`);
                        receipt = await uploadFile(form, file, percent => setStatus(`${index + 1} of ${selected.length}: ${file.name} — ${percent === 100 ? 'finishing upload' : percent + '%'}`));
                        receipts.current.set(key, receipt);
                    }
                    form.append('uploadReceipt', receipt);
                }
                for (const name of Object.keys(files))
                    form.delete(name);
                setStatus('Saving homework...');
                const result = await action(form);
                if (result?.error) {
                    setError(result.error);
                    setStatus('');
                }
                else
                    setStatus('Saved. Opening updated homework...');
            }
            catch (cause) {
                if (isHomeworkRedirect(cause))
                    throw cause;
                setError(cause instanceof Error ? cause.message : 'Unable to confirm the save. Your form is kept; check the task before retrying.');
                setStatus('');
            }
            finally {
                busy.current = false;
            }
        });
    };
    return <FilesContext.Provider value={{ files, set }}><form id={formId} action={action as (form: FormData) => Promise<void>} onSubmit={submit} className={className} aria-busy={pending}>
  {error && <p ref={errorPanel} tabIndex={-1} role="alert" className="col-span-full rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
  {status && <p role="status" aria-live="polite" className="col-span-full rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-[#22304a]">{status}</p>}
  <fieldset disabled={pending} className="contents">{children}</fieldset>
  {pending && <p className="text-xs text-[#617184]">Keep this page open until the save is confirmed.</p>}
 </form></FilesContext.Provider>;
}
export function HomeworkFilePicker({ name, label = 'Attach files (optional)' }: {
    name: string;
    label?: string;
}) {
    const queue = useContext(FilesContext), [fallback, setFallback] = useState<File[]>([]);
    const input = useRef<HTMLInputElement>(null);
    const selected = queue?.files[name] ?? fallback;
    const [error, setError] = useState('');
    const set = (next: File[]) => { if (queue)
        queue.set(name, next);
    else
        setFallback(next); };
    return <div className="grid min-w-0 gap-2 text-sm"><label className="grid min-w-0 gap-2 rounded-xl font-semibold text-[#22304a] focus-within:outline-2 focus-within:outline-offset-4 focus-within:outline-[#24466e]">{label}<input ref={input} name={name} type="file" multiple accept={HOMEWORK_FILE_ACCEPT} onChange={event => { const incoming = Array.from(event.currentTarget.files ?? []); if (!incoming.length)
        return; const next = queue ? [...new Map([...selected, ...incoming].map(file => [fileKey(name, file), file])).values()] : incoming; try {
        validateHomeworkFiles(next);
        set(next);
        setError('');
    }
    catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Check the selected files.');
    } if (queue)
        event.currentTarget.value = ''; }} className="sr-only"/><span className="w-fit cursor-pointer rounded-full bg-[#22304a] px-4 py-3 text-sm font-semibold text-white">{selected.length ? "Add more files" : "Choose files"}</span></label>
  <p className="text-xs text-[#617184]">Photos, audio, video, PDF or Office files. Up to 10 files, 20 MB each, 40 MB per batch. You can choose more files before saving.</p>
  {error && <p role="alert" className="text-red-700">{error}</p>}
  {selected.length > 0 && <ul className="grid gap-2">{selected.map(file => <li key={fileKey(name, file)} className="flex min-w-0 items-center justify-between gap-3 rounded-xl border bg-white p-3"><span className="min-w-0 break-words">{file.name} <span className="text-xs text-[#617184]">({(file.size / 1024 / 1024).toFixed(1)} MB)</span></span>{queue && <button type="button" onClick={() => set(selected.filter(item => fileKey(name, item) !== fileKey(name, file)))} className="min-h-11 shrink-0 rounded-lg border px-3">Remove</button>}</li>)}</ul>}
 </div>;
}
