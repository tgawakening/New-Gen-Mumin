import { createHash } from "node:crypto";

export const MAX_CERTIFICATE_RECIPIENTS = 20;
export function certificateRecipients(ids: string[], names: string[], eligible: Array<{ id: string; name: string }>) {
  if (!ids.length || ids.length > MAX_CERTIFICATE_RECIPIENTS || ids.some(id => !id)) throw new Error("Choose between one and 20 children.");
  if (new Set(ids).size !== ids.length) throw new Error("Choose each child only once.");
  const recipients = ids.map((id, index) => {
    const student = eligible.find(student => student.id === id);
    if (!student) throw new Error("Choose eligible enrolled children only.");
    const name = (names[index]?.trim() || student.name).replace(/\s+/g, " ");
    if (!name || name.length > 80) throw new Error("Each certificate name must be between 1 and 80 characters.");
    return { id, name };
  }).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const displayName = recipients.map(recipient => recipient.name).join(" & ");
  if (displayName.length > 170) throw new Error("Shorten the certificate names to 170 characters in total, or award smaller groups.");
  return { recipients, displayName };
}
export function certificateGroupSuffix(ids: string[]) {
  const sorted = [...ids].sort();
  if (sorted.length < 2) return "";
  if (sorted.length === 2) return `:pair:${sorted.join(":")}`;
  return `:group:${createHash("sha256").update(JSON.stringify(sorted)).digest("hex")}`;
}
