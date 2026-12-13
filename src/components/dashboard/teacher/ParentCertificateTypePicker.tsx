"use client";

import Image from "next/image";
import { useState } from "react";
import { parentCertificateStyle } from "@/lib/community/parent-certificate-style";

export function ParentCertificateTypePicker({ badges }: { badges: ReadonlyArray<{ key: string; title: string }> }) {
  const [badgeKey, setBadgeKey] = useState("MUM_OF_WEEK");
  const artwork = parentCertificateStyle(badgeKey);
  const recognition = badges.find(badge => badge.key === badgeKey);

  return (
    <div className="grid content-start gap-3">
      <label className="grid gap-2 text-sm font-bold text-[#22304a]">
        Recognition on certificate
        <select name="badgeKey" required value={badgeKey} onChange={event => setBadgeKey(event.target.value)} className="rounded-2xl border border-[#d8e3ed] bg-white px-4 py-3 font-normal">
          {badges.map(badge => <option key={badge.key} value={badge.key}>{badge.title}</option>)}
        </select>
      </label>
      <div className={`flex min-h-24 items-center gap-4 overflow-hidden rounded-2xl border px-4 ${artwork.kind === "guardian" ? "border-[#b8d7cb] bg-[#ecf5ef] text-[#204e43]" : "border-[#e9c6b6] bg-[#fff2ea] text-[#703d55]"}`}>
        <Image unoptimized src={artwork.avatar} alt="" width={64} height={96} className="h-24 w-16 object-contain object-bottom" />
        <div aria-live="polite">
          <p className="text-xs font-medium">Artwork preview</p>
          <p className="font-semibold">{recognition?.title ?? artwork.title}</p>
        </div>
      </div>
    </div>
  );
}
