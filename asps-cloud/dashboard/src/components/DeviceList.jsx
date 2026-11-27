import StatusBadge from "./StatusBadge";
import { formatBytes, formatDate, formatPercent } from "../utils/format";

export default function DeviceList({
  devices,
  filteredDevices,
  loading,
  selectedId,
  onSelect,
  search,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  busyDeviceId,
  onEnrollment,
  onClearActionError
}) {
  return (
    <section className="panel min-w-0 overflow-hidden rounded-xl border border-[#e7ebf2] bg-white shadow-sm">
      <div className="flex items-center justify-between px-5 pb-3 pt-5">
        <div>
          <h2 className="m-0 text-base font-semibold">Устройства</h2>
          <p className="mb-0 mt-1 text-xs text-[#748096]">{filteredDevices.length} из {devices.length}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2 px-4 pb-3 sm:flex-nowrap sm:px-5">
        <label className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg border border-[#e6eaf0] bg-white px-2.5 focus-within:border-blue-300">
          <span className="rotate-[-20deg] text-lg leading-none text-[#8b95a4]">⌕</span>
          <input
            className="h-full w-full min-w-0 border-0 bg-transparent text-xs text-[#172033] outline-none placeholder:text-[#a1aaba]"
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Поиск по имени или коду"
          />
        </label>
        <select
          className="h-9 max-w-full rounded-lg border border-[#e6eaf0] bg-white px-2 text-xs text-[#58657a] outline-none sm:max-w-[145px]"
          value={statusFilter}
          onChange={(event) => onStatusFilterChange(event.target.value)}
          aria-label="Фильтр по статусу"
        >
          <option value="all">Все статусы</option>
          <option value="online">В сети</option>
          <option value="offline">Не в сети</option>
          <option value="pending">Ожидают</option>
          <option value="approved">Одобрены</option>
          <option value="rejected">Отклонены</option>
        </select>
      </div>
      <div className="grid">
        {loading ? (
          <div className="grid justify-items-center gap-2 px-5 py-10 text-center text-xs text-[#8b95a5]">Загружаем устройства…</div>
        ) : filteredDevices.length === 0 ? (
          <div className="grid justify-items-center gap-2 px-5 py-10 text-center text-xs text-[#8b95a5]">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#f0f3f8] text-lg text-[#8290a4]">—</span>
            <strong className="text-sm text-[#58657a]">{devices.length ? "Ничего не найдено" : "Устройства ещё не подключены"}</strong>
            <span>{devices.length ? "Измените поисковый запрос или фильтр." : "После регистрации устройства появятся здесь."}</span>
          </div>
        ) : filteredDevices.map((device) => (
          <div key={device.id} className={`border-t border-[#f0f2f6] px-3 ${selectedId === device.id ? "bg-[#f6f8fd] shadow-[inset_2px_0_#3970dc]" : ""}`}>
            <button
              className="grid w-full grid-cols-[34px_minmax(80px,1fr)_minmax(120px,1fr)_74px_10px] items-center gap-2.5 bg-transparent px-1.5 py-3.5 text-left text-inherit max-[620px]:grid-cols-[34px_minmax(80px,1fr)_auto_10px] max-[620px]:gap-2"
              onClick={() => {
                onSelect(device.id);
                onClearActionError();
              }}
            >
              <span className={`grid h-8 w-8 place-items-center rounded-[9px] text-xs font-bold ${device.live_status === "offline" || device.status === "rejected" ? "bg-[#eef0f4] text-[#657187]" : device.status === "pending" || device.status === "approved" ? "bg-[#fff3dc] text-[#9a6b22]" : "bg-[#eaf0ff] text-[#365da8]"}`}>
                {(device.name || "A").slice(0, 1).toUpperCase()}
              </span>
              <span className="grid min-w-0 gap-1">
                <strong className="truncate text-[11px] font-semibold">{device.name || "Без имени"}</strong>
                <small className="truncate font-mono text-[10px] text-[#8a95a6]">{device.device_code}</small>
              </span>
              <span className="grid min-w-0 justify-items-start gap-1 max-[620px]:justify-items-end">
                <StatusBadge status={device.live_status || device.status} />
                <small className="truncate text-[10px] text-[#8a95a6] max-[620px]:hidden">Последняя связь: {formatDate(device.last_seen)}</small>
              </span>
              <span className="grid gap-1 text-[9px] text-[#8993a2] max-[620px]:hidden">
                <span className="flex justify-between gap-1">CPU <strong className="text-[10px] font-semibold text-[#47546b]">{formatPercent(device.cpu_usage)}</strong></span>
                <span className="flex justify-between gap-1">RAM <strong className="text-[10px] font-semibold text-[#47546b]">{formatBytes(device.ram_used)}</strong></span>
              </span>
              <span className="text-xl text-[#aab3c0]">›</span>
            </button>
            {device.status === "pending" && (
              <div className="flex flex-col gap-2 px-1.5 pb-3 sm:flex-row sm:items-center sm:justify-between">
                <span className="text-[10px] text-[#8d6a32]">Проверьте MAC-адрес перед подтверждением.</span>
                <div className="flex gap-1.5">
                  <button
                    className="inline-flex min-h-[30px] items-center justify-center rounded-lg bg-[#2e63d3] px-3 text-[11px] font-semibold text-white hover:bg-[#2456bd] disabled:cursor-wait disabled:opacity-60"
                    onClick={() => onEnrollment(device, "approve")}
                    disabled={busyDeviceId === device.id}
                  >
                    {busyDeviceId === device.id ? "…" : "Одобрить"}
                  </button>
                  <button
                    className="inline-flex min-h-[30px] items-center justify-center rounded-lg border border-[#f0d7d7] bg-white px-3 text-[11px] font-semibold text-[#b94a48] hover:bg-[#fff6f5] disabled:cursor-wait disabled:opacity-60"
                    onClick={() => onEnrollment(device, "reject")}
                    disabled={busyDeviceId === device.id}
                  >
                    Отклонить
                  </button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
