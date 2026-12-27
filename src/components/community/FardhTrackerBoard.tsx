import { isTrackerHolidayDate, TRACKER_HOLIDAY_MESSAGE } from "@/lib/community/tracker-holiday";
import Image from "next/image";
import Link from "next/link";
import { Check, LockKeyhole, MoonStar, Sparkles } from "lucide-react";

import { FARDH_PRAYERS, prettyDay, shiftDay, type FardhPrayerKey } from "@/lib/community/fardh-tracker";

type RecordShape = { dayKey: string; fajr: boolean; dhuhr: boolean; asr: boolean; maghrib: boolean; isha: boolean };

type Props = {
  days: string[];
  today: string;
  start: string;
  records: Map<string, RecordShape>;
  action: (formData: FormData) => void | Promise<void>;
  locked?: boolean;
  queryPrefix?: string;
};

export function FardhTrackerBoard({ days, today, start, records, action, locked = false, queryPrefix = "" }: Props) {
  const holidayPaused = isTrackerHolidayDate(today);
  const holidayWeek = days.some(isTrackerHolidayDate);
  const colors: Record<FardhPrayerKey, string> = {
    fajr: "from-cyan-500 to-blue-700",
    dhuhr: "from-amber-400 to-orange-600",
    asr: "from-fuchsia-500 to-pink-700",
    maghrib: "from-emerald-400 to-green-700",
    isha: "from-violet-500 to-indigo-800",
  };

  return <div className="space-y-5">
    {(holidayPaused || holidayWeek) && <div role="status" className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-[#22304a]"><p className="font-bold text-base">Holiday break · 27 December to 4 January</p><p>{holidayPaused ? TRACKER_HOLIDAY_MESSAGE : "These holiday dates are exempt from logging. Existing submissions remain visible. No catch-up is required."}</p></div>}
    <section className="relative overflow-hidden rounded-[30px] bg-[radial-gradient(circle_at_top,#274d78_0%,#13233d_48%,#081426_100%)] p-5 text-white shadow-xl sm:p-7 md:min-h-[290px]">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 hidden md:block">
        <Image src="/images/fardh/fardh-boy.png" alt="" width={420} height={630} className="absolute -bottom-20 -left-8 h-[300px] w-auto object-contain lg:-left-2 lg:h-[340px]" priority />
        <Image src="/images/fardh/fardh-girl.png" alt="" width={420} height={630} className="absolute -bottom-20 -right-8 h-[300px] w-auto object-contain lg:-right-2 lg:h-[340px]" priority />
      </div>
      <div className="relative z-10 mx-auto flex max-w-3xl flex-col gap-5 text-center md:px-24 lg:px-16">
        <div>
          <div className="flex items-center justify-center gap-2 text-amber-300"><MoonStar className="h-6 w-6"/><span className="text-xs font-bold uppercase tracking-[0.24em]">My weekly Fardh tracker</span></div>
          <h2 className="mt-3 text-3xl font-black sm:text-4xl">Five prayers. A stronger you.</h2>
          <p className="mt-3 leading-7 text-slate-200">&ldquo;The first deed for which a person will be brought to account on the Day of Resurrection will be his prayer.&rdquo; <span className="text-amber-300">Jami at-Tirmidhi 413</span></p>
        </div>
        <div className="mx-auto max-w-xl rounded-3xl border border-amber-300/30 bg-[#10213b]/85 p-4 text-sm leading-6 backdrop-blur-sm"><p className="font-bold text-amber-300">Chase your ajr - not points.</p><p className="text-slate-200">Points celebrate sincerity and consistency; salah brings us closer to Allah.</p></div>
      </div>
      <div aria-hidden="true" className="mt-3 flex h-28 items-end justify-between overflow-hidden md:hidden">
        <Image src="/images/fardh/fardh-boy.png" alt="" width={420} height={630} className="h-36 w-auto object-contain" />
        <Image src="/images/fardh/fardh-girl.png" alt="" width={420} height={630} className="h-36 w-auto object-contain" />
      </div>
    </section>

    <div className="flex items-center justify-between gap-3">
      <Link className="rounded-full border border-[#d8e3ed] bg-white px-4 py-2 text-sm font-bold text-[#22304a]" href={`?${queryPrefix}week=${shiftDay(start,-7)}`}>Previous</Link>
      <p className="text-center text-sm font-bold text-[#22304a]">Week of {prettyDay(start)}</p>
      <Link className="rounded-full border border-[#d8e3ed] bg-white px-4 py-2 text-sm font-bold text-[#22304a]" href={`?${queryPrefix}week=${shiftDay(start,7)}`}>Next</Link>
    </div>

    {!holidayPaused && <p className="text-sm text-[#68758a]">Choose the correct day, check or uncheck prayers, then save. You can correct submitted days or clear all prayers. Your points and Qabila total adjust automatically.</p>}
    <div className="grid gap-4 lg:grid-cols-7">
      {days.map((day) => {
        const record = records.get(day);
        const future = day > today;
        const holiday = isTrackerHolidayDate(day);
        const paused = holiday || holidayPaused;
        const completed = FARDH_PRAYERS.filter((prayer) => record?.[prayer.key]).length;
        if (holiday && !record) return <div key={day} className="rounded-[26px] border border-amber-200 bg-amber-50 p-3 text-[#22304a]"><p className="font-black">{prettyDay(day)}</p><p className="mt-2 text-sm font-semibold">Holiday break</p><p className="mt-1 text-xs text-slate-600">No record required.</p></div>;
        return <form action={action} key={day} className={`rounded-[26px] border p-3 shadow-sm ${day === today ? "border-amber-400 bg-amber-50" : "border-[#eadfce] bg-white"} ${future ? "opacity-60" : ""}`}>
          <input type="hidden" name="dayKey" value={day}/>
          <div className="mb-3 flex items-center justify-between"><div><p className="font-black text-[#17243a]">{prettyDay(day)}</p><p className="text-xs text-[#68758a]">{holiday ? "Holiday · saved record" : day === today && !paused ? "Today - tap prayers below" : future ? "Not open yet" : record ? `${completed}/5 recorded` : "No record"}</p></div>{future || paused ? <LockKeyhole className="h-4 w-4 text-slate-500"/> : <Sparkles className="h-4 w-4 text-amber-500"/>}</div>
          <div className="space-y-2">
            {FARDH_PRAYERS.map((prayer) => {
              const done = Boolean(record?.[prayer.key]);
              const disabled = future || locked || paused;
              return <label key={prayer.key} className={`relative flex items-center gap-2 overflow-hidden rounded-2xl bg-gradient-to-r p-3 text-white ${colors[prayer.key]} ${disabled && !done ? "cursor-not-allowed" : "cursor-pointer"} ${done ? "ring-2 ring-emerald-300" : "shadow-sm"}`}>
                <input aria-label={`Mark ${prayer.label} complete for ${prettyDay(day)}`} name="prayer" value={prayer.key} type="checkbox" defaultChecked={done} disabled={disabled} className="peer sr-only"/>
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/20">{prayer.icon}</span>
                <span className="min-w-0 flex-1"><span className="block text-sm font-black">{prayer.label}</span><span className="block text-[10px] text-white/85">{done ? "Recorded" : paused ? "Read only" : future ? "Locked" : "Tap to mark complete"}</span></span>
                <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border-2 border-white bg-white/10 text-emerald-700 transition peer-checked:bg-white peer-checked:[&>svg]:opacity-100"><Check className="h-5 w-5 opacity-0 transition"/></span>
              </label>;
            })}
          </div>
          <button disabled={future || locked || paused} className="mt-3 w-full rounded-2xl bg-[#17243a] px-3 py-2 text-sm font-bold text-white disabled:cursor-not-allowed disabled:bg-slate-300">{paused ? "Holiday pause" : future ? "Available on this day" : record ? "Save changes" : "Save selected prayers"}</button>
        </form>;
      })}
    </div>

    <section className="grid gap-3 sm:grid-cols-5">{FARDH_PRAYERS.map((prayer) => <div key={prayer.key} className={`rounded-2xl bg-gradient-to-br ${colors[prayer.key]} p-4 text-white shadow-sm`}><p className="text-2xl">{prayer.icon}</p><p className="mt-2 font-black">{prayer.label}</p><p className="text-sm text-white/85">{prayer.points} points</p></div>)}</section>
  </div>;
}
