"use client";

import Image from "next/image";
import { useState } from "react";
import { PARENT_WEEKLY_BADGE_KEYS, parentCertificateStyle } from "@/lib/community/parent-certificate-style";

type RecipientOption = { id: string; name: string };

export function ParentCertificateTypePicker({ badges, parents, teachers }: {
  badges: ReadonlyArray<{ key: string; title: string }>;
  parents: RecipientOption[];
  teachers: RecipientOption[];
}) {
  const [badgeKey, setBadgeKey] = useState("MUM_OF_WEEK");
  const [recipient, setRecipient] = useState("");
  const [recipientType, setRecipientType] = useState<"parent" | "teacher">(parents.length || !teachers.length ? "parent" : "teacher");
  const recipients = recipientType === "teacher" ? teachers : parents;
  const selectableBadges = recipientType === "teacher"
    ? badges.filter(badge => PARENT_WEEKLY_BADGE_KEYS.some(key => key === badge.key))
    : badges;
  const selectedKey = selectableBadges.some(badge => badge.key === badgeKey) ? badgeKey : "MUM_OF_WEEK";
  const artwork = parentCertificateStyle(selectedKey);
  const recognition = selectableBadges.find(badge => badge.key === selectedKey);

  return (
    <>
      <div className="grid content-start gap-3 text-sm font-bold text-[#22304a]">
        <fieldset className="flex flex-wrap gap-3">
          <legend className="mb-2">Recipient type</legend>
          <label className="flex items-center gap-2 font-normal"><input type="radio" name="recipientType" checked={recipientType === "parent"} onChange={() => { setRecipientType("parent"); setRecipient(""); }} />Parent or guardian</label>
          <label className="flex items-center gap-2 font-normal"><input type="radio" name="recipientType" checked={recipientType === "teacher"} onChange={() => { setRecipientType("teacher"); setRecipient(""); }} />Teacher ({teachers.length})</label>
        </fieldset>
        <label className="grid gap-2">
          {recipientType === "teacher" ? "Teacher name" : "Parent or guardian name"}
          <select name="recipient" required value={recipient} onChange={event => setRecipient(event.target.value)} className="rounded-2xl border border-[#d8e3ed] bg-white px-4 py-3 font-normal">
            <option value="">{!recipients.length ? "No eligible accounts found" : recipientType === "teacher" ? "Choose a teacher" : "Choose a parent or guardian"}</option>
            {recipients.map(person => <option key={person.id} value={`${recipientType}:${person.id}`}>{person.name}</option>)}
          </select>
        </label>
      </div>
      <div className="grid content-start gap-3">
      <label className="grid gap-2 text-sm font-bold text-[#22304a]">
        Recognition on certificate
        <select name="badgeKey" required value={selectedKey} onChange={event => setBadgeKey(event.target.value)} className="rounded-2xl border border-[#d8e3ed] bg-white px-4 py-3 font-normal">
          {selectableBadges.map(badge => <option key={badge.key} value={badge.key}>{badge.title}</option>)}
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
    </>
  );
}
