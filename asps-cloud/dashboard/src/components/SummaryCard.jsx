const tones = {
  slate: "bg-[#f0f3f8] text-[#51627b]",
  green: "bg-[#e8f7f0] text-[#16875b]",
  amber: "bg-[#fff4df] text-[#ad741c]",
  blue: "bg-[#eaf0ff] text-[#315fb7]"
};

const icons = {
  devices: (
    <>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
    </>
  ),
  online: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="m8.5 12 2.3 2.3 4.7-4.8" />
    </>
  ),
  offline: (
    <>
      <path d="M5 8.5a11 11 0 0 1 14 0M8.5 12a6 6 0 0 1 7 0M12 17h.01" />
      <path d="m4 4 14 14" />
    </>
  ),
  pending: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  faults: (
    <>
      <path d="M10.3 3.9 2.8 17a2 2 0 0 0 1.7 3h15a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
      <path d="M12 9v4m0 3h.01" />
    </>
  )
};

export default function SummaryCard({ label, value, note, icon, tone = "slate" }) {
  return (
    <article className="flex min-h-[100px] items-start gap-3.5 rounded-xl border border-[#e7ebf2] bg-white p-[18px] shadow-sm max-[380px]:gap-1.5 max-[380px]:p-2">
      <div className={`grid h-[34px] w-[34px] shrink-0 place-items-center rounded-[10px] max-[380px]:h-6 max-[380px]:w-6 ${tones[tone]}`}>
        <svg aria-hidden="true" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" viewBox="0 0 24 24">
          {icons[icon]}
        </svg>
      </div>
      <div className="grid min-w-0 gap-1">
        <span className="min-w-0 break-words text-[11px] text-[#6f7a8e]">{label}</span>
        <strong className="min-w-0 break-words text-2xl leading-tight">{value}</strong>
        <small className="min-w-0 break-words text-[10px] text-[#98a1af]">{note}</small>
      </div>
    </article>
  );
}
