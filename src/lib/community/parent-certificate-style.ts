export const PARENT_WEEKLY_BADGE_KEYS = ["MUM_OF_WEEK", "GUARDIAN_OF_WEEK"] as const;

export function parentCertificateStyle(badgeKey: string) {
  return badgeKey === "GUARDIAN_OF_WEEK"
    ? { kind: "guardian", title: "Guardian of the Week", avatar: "/gen-mumin-chars/guardian-certificate-v1.png" } as const
    : { kind: "mum", title: "Mum of the Week", avatar: "/gen-mumin-chars/mum-certificate-v1.png" } as const;
}
