export function adminCancellation(metadata: unknown): {
  state: string;
  mode?: "CANCEL" | "FEE_FREE";
  enrollmentIds?: string[];
  requestedAt: string;
  completedAt?: string;
  actor: string;
  reason: string;
} | null {
  if (
    !metadata ||
    typeof metadata !== "object" ||
    !("adminCancellation" in metadata)
  )
    return null;
  const value = metadata.adminCancellation;
  if (
    !value ||
    typeof value !== "object" ||
    !("state" in value) ||
    !["REQUESTED", "COMPLETE"].includes(String(value.state))
  )
    return null;
  return value as ReturnType<typeof adminCancellation>;
}
