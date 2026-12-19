/** Allow only known local post-login destinations. */
export function safeJoinReturn(value: unknown) {
  return typeof value === "string" && (/^\/teacher\/term-evaluations(?:\?campaign=[a-zA-Z0-9_-]{1,128})?$/.test(value) || /^\/join\/[a-zA-Z0-9_-]{1,128}$/.test(value) || /^\/(?:(?:teacher|communications)\/payroll|feedback\/monthly)\?month=20\d{2}-(0[1-9]|1[0-2])$/.test(value)) ? value : null;
}
