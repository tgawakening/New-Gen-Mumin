/** Display order follows names, independently of the ID order used for retry safety. */
export function certificateNames(savedName: string | null | undefined, fallbackNames: string[]) {
  const savedNames = savedName?.trim() ? savedName.split(/\s*&\s*/) : [];
  const names = savedNames.length && (fallbackNames.length < 2 || savedNames.length === fallbackNames.length) ? savedNames : fallbackNames;
  return names.map(name => name.trim().replace(/\s+/g, " ")).filter(Boolean)
    .sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base", numeric: true }));
}
export function certificateGroupName(value: string) {
  const name = value.trim().replace(/\s+/g, " ");
  if (name.length > 80) throw new Error("Keep the group name within 80 characters.");
  return name || null;
}
export function weeklyCertificateTitle(kind: string | null | undefined, count: number) {
  return count > 1 ? "Mumins of the Week" : kind === "girl" ? "Mumina of the Week" : "Mumin of the Week";
}
