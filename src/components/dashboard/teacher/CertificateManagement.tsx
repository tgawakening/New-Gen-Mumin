import { Pencil, Trash2 } from "lucide-react";
import { saveCertificateEdits, removeWeeklyCertificate } from "@/app/teacher/certificate-actions";
import { FormSubmitButton } from "@/components/dashboard/FormSubmitButton";
import { currentRecognitionWeek } from "@/lib/community/recognition-week";

type Props = {
  id: string;
  parent?: boolean;
  recipientName: string;
  evidence: string;
  featuredWeek: string | null;
  certificateKind?: string | null;
  groupName?: string | null;
  recipientCount?: number;
  previewCode?: string;
  initialOpen?: "edit" | "delete";
};

const field = "min-h-11 w-full rounded-xl border border-[#d8e3ed] bg-white px-3 py-2 text-sm font-normal text-[#22304a]";

export function CertificateManagement({ id, parent = false, recipientName, evidence, featuredWeek, certificateKind, groupName, recipientCount = 1, previewCode, initialOpen }: Props) {
  const shared = !parent && recipientCount > 1;
  const kind = certificateKind === "boy" || certificateKind === "girl" ? certificateKind : "";
  return <div className="grid w-full gap-2">
    <details open={initialOpen === "edit" || undefined} className="rounded-xl border border-[#d8e3ed] bg-white p-3">
      <summary className="cursor-pointer list-none text-sm font-bold text-[#24466e]"><span className="inline-flex items-center gap-2"><Pencil className="h-4 w-4" />Edit certificate</span></summary>
      <form action={saveCertificateEdits} className="mt-3 grid gap-3">
        <input type="hidden" name="awardId" value={id} />
        <input type="hidden" name="parent" value={String(parent)} />
        {previewCode ? <input type="hidden" name="previewCode" value={previewCode} /> : null}
        <label className="grid gap-1 text-xs font-semibold text-[#22304a]">{shared ? "Printed learner names" : "Name on certificate"}
          <input name="recipientName" required maxLength={shared ? 170 : 80} defaultValue={recipientName} className={field} />
          {shared ? <span className="font-normal text-[#617184]">Separate the {recipientCount} names with &amp;. The linked learner accounts stay unchanged.</span> : null}
        </label>
        {shared ? <label className="grid gap-1 text-xs font-semibold text-[#22304a]">Group / class name<input name="groupName" maxLength={80} defaultValue={groupName ?? ""} className={field} /></label> : null}
        {!parent ? <label className="grid gap-1 text-xs font-semibold text-[#22304a]">Certificate title and artwork
          <select name="certificateKind" defaultValue={kind} className={field}>
            <option value="">Keep current artwork (automatic if not set)</option>
            <option value="boy">{shared ? "Mumins of the Week (boys artwork)" : "Mumin of the Week"}</option>
            <option value="girl">{shared ? "Mumins of the Week (girls artwork)" : "Mumina of the Week"}</option>
          </select>
        </label> : null}
        <label className="grid gap-1 text-xs font-semibold text-[#22304a]">Award week begins (Monday)
          <input type="date" name="featuredWeek" required={Boolean(featuredWeek)} min="2000-01-03" max={currentRecognitionWeek()} step={7} defaultValue={featuredWeek ?? ""} className={field} />
        </label>
        <label className="grid gap-1 text-xs font-semibold text-[#22304a]">Reason
          <textarea name="evidence" required minLength={12} maxLength={240} rows={4} defaultValue={evidence} className={field} />
        </label>
        <p className="text-xs leading-5 text-[#617184]">Updates the existing certificate and keeps its link, visibility and allocated Qabila points. No new publication email is sent.</p>
        <FormSubmitButton pendingLabel="Saving..." className="w-fit rounded-full bg-[#172b49] px-4 py-2.5 text-xs font-bold text-white">Save changes</FormSubmitButton>
      </form>
    </details>
    <details open={initialOpen === "delete" || undefined} className="rounded-xl border border-[#efb3b3] bg-white p-3">
      <summary className="cursor-pointer list-none text-sm font-bold text-[#b24646]"><span className="inline-flex items-center gap-2"><Trash2 className="h-4 w-4" />Delete certificate</span></summary>
      <form action={removeWeeklyCertificate} className="mt-3 grid gap-3">
        <input type="hidden" name="awardId" value={id} />
        <input type="hidden" name="parent" value={String(parent)} />
        {previewCode ? <input type="hidden" name="previewCode" value={previewCode} /> : null}
        <p className="text-xs leading-5 text-[#617184]">Permanently delete this certificate from the history and recipient portals, remove its linked notifications, and reverse its awarded points.</p>
        <label className="flex items-start gap-2 text-xs font-semibold"><input type="checkbox" name="confirmDelete" required className="mt-0.5" />I confirm permanent deletion.</label>
        <FormSubmitButton pendingLabel="Deleting..." className="w-fit rounded-full bg-[#b24646] px-4 py-2.5 text-xs font-bold text-white">Yes, delete certificate</FormSubmitButton>
      </form>
    </details>
  </div>;
}

