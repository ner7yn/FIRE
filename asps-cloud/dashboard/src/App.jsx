import { useCallback, useEffect, useMemo, useState } from "react";
import { apiRequest, login } from "./api/client";
import DashboardHeader from "./components/DashboardHeader";
import DeviceDetails from "./components/DeviceDetails";
import DeviceList from "./components/DeviceList";
import LoginPage from "./components/LoginPage";
import SummaryCard from "./components/SummaryCard";
import useDashboardData from "./hooks/useDashboardData";
import useDeviceDetails from "./hooks/useDeviceDetails";

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem("asps_cloud_token"));
  const [loginError, setLoginError] = useState("");
  const [actionError, setActionError] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const [activeTab, setActiveTab] = useState("overview");
  const [journalFilter, setJournalFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [refreshKey, setRefreshKey] = useState(0);
  const [detailRefreshKey, setDetailRefreshKey] = useState(0);
  const [busyDeviceId, setBusyDeviceId] = useState(null);

  const clearSession = useCallback(() => {
    localStorage.removeItem("asps_cloud_token");
    setToken(null);
    setSelectedId(null);
  }, []);

  const dashboard = useDashboardData(token, refreshKey, clearSession);

  useEffect(() => {
    if (dashboard.devices.length === 0) {
      setSelectedId(null);
      return;
    }
    setSelectedId((current) => {
      if (current && dashboard.devices.some((device) => device.id === current)) return current;
      return (dashboard.devices.find((device) => !["pending", "rejected"].includes(device.status)) || dashboard.devices[0]).id;
    });
  }, [dashboard.devices]);

  const filteredDevices = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return dashboard.devices.filter((device) => {
      const status = device.live_status || device.status;
      const matchesSearch = !needle || `${device.name || ""} ${device.device_code}`.toLowerCase().includes(needle);
      return matchesSearch && (statusFilter === "all" || status === statusFilter);
    });
  }, [dashboard.devices, search, statusFilter]);

  const selectedDevice = dashboard.devices.find((device) => device.id === selectedId) || filteredDevices[0] || dashboard.devices[0] || null;
  const selectedDeviceId = selectedId || selectedDevice?.id || null;
  const deviceDetails = useDeviceDetails(token, selectedDeviceId, detailRefreshKey, clearSession);
  const detailDevice = deviceDetails.details?.device || selectedDevice;

  const journal = useMemo(() => {
    if (!deviceDetails.details) return [];
    return [
      ...deviceDetails.details.events.map((entry) => ({ ...entry, kind: "event", occurredAt: entry.event_time })),
      ...deviceDetails.details.errors.map((entry) => ({ ...entry, kind: "error", occurredAt: entry.event_time }))
    ]
      .filter((entry) => journalFilter === "all" || entry.kind === journalFilter)
      .sort((a, b) => new Date(b.occurredAt) - new Date(a.occurredAt));
  }, [deviceDetails.details, journalFilter]);

  const handleLogin = async (loginName, password) => {
    setLoginError("");
    try {
      const result = await login(loginName, password);
      localStorage.setItem("asps_cloud_token", result.token);
      setToken(result.token);
    } catch (error) {
      setLoginError(error.message);
    }
  };

  const handleEnrollment = async (device, action) => {
    if (action === "reject" && !window.confirm(`Отклонить регистрацию ${device.name || device.device_code}?`)) return;
    setActionError("");
    setBusyDeviceId(device.id);
    try {
      await apiRequest(token, `/api/devices/${device.id}/enrollment/${action}`, { method: "POST" });
      setRefreshKey((current) => current + 1);
    } catch (error) {
      if (error.status === 401) clearSession();
      else setActionError(error.message);
    } finally {
      setBusyDeviceId(null);
    }
  };

  const handleFirmwareUpload = async (file, version) => {
    if (!selectedDeviceId) return;
    try {
      await apiRequest(token, `/api/devices/${selectedDeviceId}/firmware`, {
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
          "X-Firmware-Filename": encodeURIComponent(file.name),
          "X-Firmware-Version": String(version)
        },
        body: file
      });
      setDetailRefreshKey((current) => current + 1);
      setRefreshKey((current) => current + 1);
    } catch (error) {
      if (error.status === 401) clearSession();
      throw error;
    }
  };

  if (!token) return <LoginPage onLogin={handleLogin} error={loginError} />;

  return (
    <main className="min-h-screen bg-[#f5f7fb]">
      <DashboardHeader
        refreshing={dashboard.refreshing}
        onRefresh={() => {
          dashboard.setRefreshing(true);
          setRefreshKey((current) => current + 1);
        }}
        onLogout={clearSession}
      />

      <div className="mx-auto w-full max-w-[1720px] px-3 py-5 sm:px-6 sm:py-7 xl:px-9">
        <section className="mb-6 flex items-end justify-between gap-4 max-[620px]:items-start">
          <div>
            <p className="mb-2 text-[14px] font-bold tracking-[0.13em]">МОНИТОРИНГ СИСТЕМЫ</p>
            <p className="mb-0 mt-1.5 text-sm text-[#748096]">Состояние подключённых ASPS-устройств в реальном времени.</p>
          </div>
          <div className="mb-1 flex shrink-0 items-center gap-2 text-xs text-[#56816e] max-[620px]:mt-5 max-[620px]:text-[10px]">
            <span className={`h-2 w-2 rounded-full ${dashboard.apiConnected ? "bg-[#20b279]" : "bg-[#97a1b1]"}`} />
            {dashboard.apiConnected ? "Система работает" : dashboard.loading ? "Подключение…" : "Нет связи"}
          </div>
        </section>

        {dashboard.loadError && <div className="mb-4 rounded-lg border border-[#f2d5d3] bg-[#fff5f4] p-3 text-xs text-[#a94442]" role="alert">{dashboard.loadError}</div>}
        {actionError && <div className="mb-4 rounded-lg border border-[#f2d5d3] bg-[#fff5f4] p-3 text-xs text-[#a94442]" role="alert">{actionError}</div>}

        <section className="mb-5 grid grid-cols-2 gap-2 lg:grid-cols-5 lg:gap-3.5">
          <SummaryCard label="Всего устройств" value={dashboard.summary?.total ?? "—"} note="Зарегистрировано в Cloud" icon="devices" />
          <SummaryCard label="В сети" value={dashboard.summary?.online ?? "—"} note="Связь за последние 5 минут" icon="online" tone="green" />
          <SummaryCard label="Не в сети" value={dashboard.summary?.offline ?? "—"} note="Нет свежих отчётов" icon="offline" tone="amber" />
          <SummaryCard label="Ожидают подтверждения" value={dashboard.summary?.pending ?? "—"} note="Новые устройства" icon="pending" tone="blue" />
          <SummaryCard label="Неисправности" value={dashboard.summary?.faults ?? "—"} note="По данным датчиков" icon="faults" tone="amber" />
        </section>

        <section className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(330px,1fr)_minmax(440px,1.2fr)] min-[1313px]:grid-cols-[minmax(360px,1fr)_minmax(480px,1.3fr)]">
          <DeviceList
            devices={dashboard.devices}
            filteredDevices={filteredDevices}
            loading={dashboard.loading}
            selectedId={selectedDeviceId}
            onSelect={setSelectedId}
            search={search}
            onSearchChange={setSearch}
            statusFilter={statusFilter}
            onStatusFilterChange={setStatusFilter}
            busyDeviceId={busyDeviceId}
            onEnrollment={handleEnrollment}
            onClearActionError={() => setActionError("")}
          />

          <DeviceDetails
            device={detailDevice}
            details={deviceDetails.details}
            detailLoading={deviceDetails.detailLoading}
            detailError={deviceDetails.detailError}
            activeTab={activeTab}
            onTabChange={setActiveTab}
            journal={journal}
            journalFilter={journalFilter}
            onJournalFilterChange={setJournalFilter}
            onUploadFirmware={handleFirmwareUpload}
            onRefresh={() => setDetailRefreshKey((current) => current + 1)}
          />
        </section>
      </div>
    </main>
  );
}
