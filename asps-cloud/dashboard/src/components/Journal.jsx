import { formatDate } from "../utils/format";

const tones = {
  NORMAL: "normal",
  FIRE: "fire",
  POTENTIAL_FIRE: "potentialFire",
  FAULT: "fault",
  ACK: "ack",
  SYSTEM: "system",
  USER_ACTION: "userAction",
  RESTORE: "restore",
  FIRMWARE_RECEIVED: "system"
};

const toneStyles = {
  normal: { rail: "bg-emerald-500", type: "bg-emerald-100 text-emerald-700" },
  fire: { rail: "bg-red-500", type: "bg-red-100 text-red-700" },
  potentialFire: { rail: "bg-orange-500", type: "bg-orange-100 text-orange-700" },
  fault: { rail: "bg-yellow-500", type: "bg-yellow-100 text-yellow-700" },
  ack: { rail: "bg-blue-500", type: "bg-blue-100 text-blue-700" },
  system: { rail: "bg-slate-400", type: "bg-slate-100 text-slate-600" },
  userAction: { rail: "bg-purple-500", type: "bg-purple-100 text-purple-700" },
  restore: { rail: "bg-green-500", type: "bg-green-100 text-green-700" },
  error: { rail: "bg-red-500", type: "bg-red-100 text-red-700" },
  default: { rail: "bg-slate-400", type: "bg-slate-100 text-slate-600" }
};

export default function Journal({ entries, filter, onFilterChange }) {
  return (
    <div className="p-4 sm:p-5">
      <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="mb-1 text-xs font-semibold">Журнал устройства</h3>
          <span className="text-[10px] text-[#748096]">События и ошибки по времени</span>
        </div>
        <div className="flex w-fit gap-1 rounded-lg bg-[#f2f4f8] p-1">
          {[
            ["all", "Все"],
            ["event", "События"],
            ["error", "Ошибки"]
          ].map(([value, label]) => (
            <button
              key={value}
              className={`rounded-md px-2.5 py-1.5 text-[10px] transition ${filter === value ? "bg-white text-[#33435f] shadow-sm" : "text-[#7b8698] hover:text-[#33435f]"}`}
              onClick={() => onFilterChange(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {entries.length === 0 ? (
        <div className="grid min-h-[230px] content-center justify-items-center gap-2 px-5 py-10 text-center text-xs text-[#8b95a5]">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#f0f3f8] text-lg text-[#8290a4]">≡</span>
          <strong className="text-sm text-[#58657a]">Записей пока нет</strong>
          <span>Новые события и ошибки появятся здесь после синхронизации.</span>
        </div>
      ) : (
        <div
          aria-label="Список событий и ошибок"
          className="journal-scrollbar max-h-[640px] overflow-y-auto rounded-lg pr-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8ca6d4] focus-visible:outline-offset-2"
          role="region"
          tabIndex={0}
        >
          {entries.map((entry) => {
            const rawEventType = entry.error_type || entry.event_type || entry.type || "Запись";
            const eventType = String(rawEventType).toUpperCase() === "FIRMWARE_RECEIVED"
              ? "Прошивка"
              : rawEventType;
            const tone = entry.kind === "error"
              ? "error"
              : tones[String(rawEventType).toUpperCase()] || "default";
            const styles = toneStyles[tone];
            return (
              <article key={`${entry.kind}-${entry.id}`} className="grid grid-cols-[2px_minmax(0,1fr)] gap-3 border-t border-[#f0f2f6] px-0.5 py-3">
                <span className={`w-0.5 rounded-sm ${styles.rail}`} />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`inline-flex rounded-md px-1.5 py-1 text-[9px] font-semibold ${entry.kind === "error" ? "bg-red-100 text-red-700" : "bg-slate-100 text-slate-600"}`}>
                      {entry.kind === "error" ? "Ошибка" : "Событие"}
                    </span>
                    <span className={`inline-flex rounded-md px-1.5 py-1 text-[10px] font-semibold ${styles.type}`}>{eventType}</span>
                    <time className="ml-auto text-[9px] text-[#9aa3b0]">{formatDate(entry.occurredAt)}</time>
                  </div>
                  <p className="mb-0 mt-2 break-words text-xs leading-relaxed text-[#36445a]">{entry.message || "Без описания"}</p>
                  {entry.kind === "error" && entry.source && <span className="mt-1 inline-block text-[9px] text-[#8a95a6]">{entry.source}</span>}
                  {(entry.stack || entry.payload) && (
                    <details className="mt-2 text-[10px] text-[#5c6b81]">
                      <summary className="cursor-pointer">Подробности</summary>
                      {entry.stack && <pre className="my-2 max-h-44 overflow-auto whitespace-pre-wrap break-words rounded-md bg-[#f5f7fb] p-2.5 text-[9px] text-[#45536b]">{entry.stack}</pre>}
                      {entry.payload && <pre className="my-2 max-h-44 overflow-auto whitespace-pre-wrap break-words rounded-md bg-[#f5f7fb] p-2.5 text-[9px] text-[#45536b]">{JSON.stringify(entry.payload, null, 2)}</pre>}
                    </details>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
