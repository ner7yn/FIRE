import { useState } from "react";
import Fact from "./Fact";
import Journal from "./Journal";
import MetricChart from "./MetricChart";
import StatusBadge from "./StatusBadge";
import { formatBytes, formatPercent } from "../utils/format";

function symbolStyles(status) {
  if (status === "offline" || status === "rejected") return "bg-[#eef0f4] text-[#657187]";
  if (status === "pending" || status === "approved") return "bg-[#fff3dc] text-[#9a6b22]";
  return "bg-[#eaf0ff] text-[#365da8]";
}

export default function DeviceDetails({
  device,
  details,
  detailLoading,
  detailError,
  activeTab,
  onTabChange,
  journal,
  journalFilter,
  onJournalFilterChange,
  onUploadFirmware,
  onRefresh
}) {
  const [firmwareUploading, setFirmwareUploading] = useState(false);
  const [firmwareMessage, setFirmwareMessage] = useState("");
  const [firmwareError, setFirmwareError] = useState(false);
  const [firmwareVersion, setFirmwareVersion] = useState("");

  if (!device) {
    return (
      <section className="grid min-h-[420px] content-center justify-items-center gap-2 rounded-xl border border-[#e7ebf2] bg-white px-5 py-10 text-center text-xs text-[#8b95a5] shadow-sm">
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#f0f3f8] text-lg text-[#8290a4]">↖</span>
        <strong className="text-sm text-[#58657a]">Выберите устройство</strong>
        <span>Здесь появятся графики телеметрии и журнал событий.</span>
      </section>
    );
  }



  const status = device.live_status || device.status;
  const latestMetric = details?.metrics?.at(-1);
  const currentCpu = latestMetric?.cpu_usage ?? device.cpu_usage;
  const ramTotal = latestMetric?.ram_total ?? device.ram_total;
  const ramUsed = latestMetric?.ram_used ?? device.ram_used;
  const currentRam = Number(ramTotal) > 0 ? (Number(ramUsed) / Number(ramTotal)) * 100 : null;
  const currentDisk = latestMetric?.disk_usage ?? device.disk_usage;
  const currentTemperature = latestMetric?.cpu_temperature ?? device.cpu_temperature;
  const parsedFirmwareVersion = firmwareVersion === "" ? NaN : Number(firmwareVersion);
  const validFirmwareVersion = Number.isInteger(parsedFirmwareVersion) &&
    parsedFirmwareVersion >= 0 && parsedFirmwareVersion <= 0xffff;
  const disabledButtonFirmware = firmwareUploading || !validFirmwareVersion ||
    status === "pending" || status === "offline" || status === "rejected";
  return (
    <section className="min-h-[420px] min-w-0 overflow-hidden rounded-xl border border-[#e7ebf2] bg-white shadow-sm">
      <div className="flex items-center justify-between gap-3 px-5 pb-4 pt-5">
        <div className="flex min-w-0 items-center gap-3">
          <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl text-base font-bold ${symbolStyles(status)}`}>
            {(device.name || "A").slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="m-0 max-w-[310px] truncate text-base font-semibold">{device.name || "Без имени"}</h2>
              <StatusBadge status={status} />
            </div>
            <span className="mt-1 inline-block truncate font-mono text-[10px] text-[#8a95a6]">{device.device_code}</span>
          </div>
        </div>
        <button
          className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-[#e6eaf0] bg-white text-lg text-[#778398] hover:bg-[#f5f8ff] hover:text-[#2e63d3]"
          title="Обновить телеметрию"
          onClick={onRefresh}
        >
          ↻
        </button>
      </div>

      <div className="flex gap-5 border-b border-[#e7ebf2] px-5">
        <button
          className={`relative py-3 text-xs ${activeTab === "overview" ? "font-semibold text-[#315fb7] after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-[#3970dc]" : "text-[#8691a3]"}`}
          onClick={() => onTabChange("overview")}
        >
          Обзор
        </button>
        <button
          className={`relative py-3 text-xs ${activeTab === "journal" ? "font-semibold text-[#315fb7] after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-[#3970dc]" : "text-[#8691a3]"}`}
          onClick={() => onTabChange("journal")}
        >
          Журнал <span className="ml-1 text-[10px] text-[#8b95a5]">{(details?.events.length || 0) + (details?.errors.length || 0)}</span>
        </button>
      </div>

      {detailError && <div className="mx-5 mt-4 rounded-lg border border-[#f2d5d3] bg-[#fff5f4] p-3 text-xs text-[#a94442]" role="alert">{detailError}</div>}
      {detailLoading && !details ? (
        <div className="grid justify-items-center gap-2 px-5 py-10 text-center text-xs text-[#8b95a5]">Загружаем данные устройства…</div>
      ) : activeTab === "overview" ? (
        <div className="p-4 sm:p-5">
          <div className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Fact label="Активные датчики" value={`${device.active_sensor_count ?? "—"} / ${device.sensor_count ?? "—"}`} />
            <Fact label="Ошибки датчиков" value={device.faulty_sensor_count ?? 0} />
            <Fact label="Версия ASPS" value={device.asps_version || "—"} />
            <Fact label="Работает" value={latestMetric?.uptime_seconds != null ? `${Math.floor(latestMetric.uptime_seconds / 3600)} ч` : "—"} />
          </div>

          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#e7ebf2] bg-[#f8faff] p-3">
            <div className="min-w-0">
              <h3 className="mb-1 text-xs font-semibold">Прошивка STM через Raspberry Pi</h3>
              <p className="m-0 text-[10px] text-[#748096]">
                Только администратор · .bin до 16 МиБ · передача выключена на Backend до проверки протокола; Modbus временно остановится, финальный результат STM пока не подтверждается.
              </p>
              {firmwareMessage && (
                <p className={`mb-0 mt-1 break-all text-[10px] ${firmwareError ? "text-[#a94442]" : "text-[#28704f]"}`} role={firmwareError ? "alert" : "status"}>{firmwareMessage}</p>
              )}
            </div>
            <label className="flex items-center gap-2 text-[10px] text-[#657187]">
              Версия (0–65535)
              <input
                className="h-9 w-24 rounded-lg border border-[#dfe5ee] px-2 text-xs text-[#263246]"
                type="number"
                min="0"
                max="65535"
                step="1"
                value={firmwareVersion}
                onChange={(event) => setFirmwareVersion(event.target.value)}
                disabled={firmwareUploading}
              />
            </label>
            <label className={`inline-flex min-h-9 shrink-0 items-center justify-center rounded-lg bg-[#2e63d3] px-3 text-xs font-semibold text-white hover:bg-[#2456bd] ${disabledButtonFirmware ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}>
              {firmwareUploading ? "Загрузка…" : "Загрузить файл"}
              <input
                className="sr-only"
                type="file"
                accept=".bin,application/octet-stream"
                disabled={disabledButtonFirmware}
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (!file) return;
                  setFirmwareUploading(true);
                  setFirmwareMessage("");
                  setFirmwareError(false);
                  try {
                    if (!validFirmwareVersion) {
                      throw new Error("Укажите версию прошивки от 0 до 65535");
                    }
                    if (file.size === 0 || file.size > 16 * 1024 * 1024) {
                      throw new Error("Размер файла должен быть от 1 байта до 16 МиБ");
                    }
                    if (!file.name.toLowerCase().endsWith(".bin")) {
                      throw new Error("Для обновления STM требуется бинарный файл .bin");
                    }
                    await onUploadFirmware(file, parsedFirmwareVersion);
                    setFirmwareMessage(`${file.name}: версия ${parsedFirmwareVersion} отправлена в Cloud.`);
                  } catch (error) {
                    setFirmwareMessage(error.message || "Не удалось загрузить файл");
                    setFirmwareError(true);
                  } finally {
                    setFirmwareUploading(false);
                  }
                }}
              />
            </label>
          </div>

          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h3 className="mb-1 text-xs font-semibold">История показателей</h3>
              <span className="text-[10px] text-[#748096]">Последние {details?.metrics.length || 0} измерений</span>
            </div>
            {detailLoading && <span className="text-[10px] text-[#8b95a5]">Обновление</span>}
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <MetricChart title="Загрузка CPU" data={details?.metrics || []} readValue={(item) => item.cpu_usage} color="#2563eb" suffix="%" formatter={(value) => value.toFixed(1)} />
            <MetricChart
              title="Использование памяти"
              data={details?.metrics || []}
              readValue={(item) => Number(item.ram_total) > 0 ? (Number(item.ram_used) / Number(item.ram_total)) * 100 : null}
              color="#14b8a6"
              suffix="%"
              formatter={(value) => value.toFixed(1)}
            />
            <MetricChart title="Использование диска" data={details?.metrics || []} readValue={(item) => item.disk_usage} color="#8b5cf6" suffix="%" formatter={(value) => value.toFixed(1)} />
            <MetricChart title="Температура CPU" data={details?.metrics || []} readValue={(item) => item.cpu_temperature} color="#f97316" suffix="" formatter={(value) => `${value.toFixed(1)}°C`} />
          </div>

          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 border-t border-[#edf0f5] pt-3 text-[10px] text-[#7c8799]">
            <span>RAM: {formatBytes(ramUsed)} / {formatBytes(ramTotal)}</span>
            <span>Диск: {formatPercent(currentDisk)}</span>
            <span>Температура: {currentTemperature == null ? "—" : `${Number(currentTemperature).toFixed(1)}°C`}</span>
            <span>CPU: {formatPercent(currentCpu)}</span>
            {currentRam != null && <span>RAM: {formatPercent(currentRam)}</span>}
          </div>
        </div>
      ) : (
        <Journal entries={journal} filter={journalFilter} onFilterChange={onJournalFilterChange} />
      )}
    </section>
  );
}
