import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

const apiBase = import.meta.env.DEV ? "http://localhost:8080" : "";
const statusLabels = {
  pending: "Ожидает подтверждения",
  approved: "Одобрено",
  rejected: "Отклонено",
  online: "В сети",
  offline: "Не в сети"
};
const journalTypeTones = {
  NORMAL: "normal",
  FIRE: "fire",
  POTENTIAL_FIRE: "potential-fire",
  FAULT: "fault",
  DISABLED: "disabled",
  ACK: "ack",
  SYSTEM: "system",
  USER_ACTION: "user-action",
  RESTORE: "restore"
};

async function apiRequest(token, path, options = {}) {
  const response = await fetch(`${apiBase}${path}`, {
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      Authorization: `Bearer ${token}`,
      ...(options.headers || {})
    }
  });
  let result = {};
  try {
    result = await response.json();
  } catch {
    result = {};
  }
  if (!response.ok) {
    const error = new Error(result.message || "Не удалось выполнить запрос");
    error.status = response.status;
    throw error;
  }
  return result;
}

function formatDate(value) {
  if (!value) return "Нет данных";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Нет данных";
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
}

function formatBytes(value) {
  if (value == null || value === "") return "—";
  const bytes = Number(value);
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} Б`;
  const units = ["КБ", "МБ", "ГБ", "ТБ"];
  let amount = bytes;
  let unitIndex = -1;
  do {
    amount /= 1024;
    unitIndex += 1;
  } while (amount >= 1024 && unitIndex < units.length - 1);
  return `${amount.toFixed(amount >= 10 ? 0 : 1)} ${units[unitIndex]}`;
}

function formatPercent(value) {
  if (value == null || value === "") return "—";
  const number = Number(value);
  return Number.isFinite(number) ? `${number.toFixed(1)}%` : "—";
}

function StatusBadge({ status }) {
  const normalized = status || "offline";
  return (
    <span className={`status-badge status-${normalized}`}>
      <span className="status-dot" />
      {statusLabels[normalized] || normalized}
    </span>
  );
}

function MetricChart({ title, data, readValue, color, suffix, formatter }) {
  const [hoveredIndex, setHoveredIndex] = useState(null);
  const chartPoints = data
    .map((item) => ({ item, value: readValue(item) }))
    .filter(({ value }) => value != null && value !== "")
    .map(({ item, value }) => ({ item, value: Number(value) }))
    .filter(({ value }) => Number.isFinite(value));
  const points = chartPoints.map(({ value }) => value);
  let path = "";
  let area = "";
  let coordinates = [];

  if (points.length) {
    const min = Math.min(0, ...points);
    const max = Math.max(...points);
    const range = max - min || 1;
    coordinates = points.map((value, index) => {
      const x = points.length === 1 ? 50 : (index / (points.length - 1)) * 100;
      const y = 44 - ((value - min) / range) * 36;
      return [x, y];
    });
    path = coordinates.map(([x, y], index) => `${index ? "L" : "M"}${x},${y}`).join(" ");
    area = `${path} L100,48 L0,48 Z`;
  }

  const latest = points.at(-1);
  const hoveredPoint = hoveredIndex === null ? null : chartPoints[hoveredIndex];
  const hoveredCoordinates = hoveredIndex === null ? null : coordinates[hoveredIndex];
  const tooltipPosition = hoveredCoordinates
    ? Math.min(85, Math.max(15, hoveredCoordinates[0]))
    : null;
  const handlePointerMove = (event) => {
    if (points.length === 0) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width));
    setHoveredIndex(Math.round(ratio * (points.length - 1)));
  };

  return (
    <article className="metric-card">
      <div className="metric-card-heading">
        <span className="metric-card-title">{title}</span>
        <strong>{latest === undefined ? "—" : formatter(latest)}{latest === undefined ? "" : suffix}</strong>
      </div>
      <div className="chart-frame" onPointerMove={handlePointerMove} onPointerLeave={() => setHoveredIndex(null)}>
        <svg viewBox="0 0 100 48" preserveAspectRatio="none" role="img" aria-label={`${title}: ${points.length} точек`}>
          {[12, 24, 36].map((y) => <line key={y} x1="0" x2="100" y1={y} y2={y} className="chart-grid" />)}
          {points.length > 0 && (
            <>
              <path d={area} fill={color} fillOpacity="0.08" />
              <path d={path} fill="none" stroke={color} strokeWidth="1.7" vectorEffect="non-scaling-stroke" />
              {hoveredCoordinates && (
                <>
                  <line
                    x1={hoveredCoordinates[0]}
                    x2={hoveredCoordinates[0]}
                    y1="4"
                    y2="47"
                    className="chart-crosshair"
                  />
                  <circle
                    cx={hoveredCoordinates[0]}
                    cy={hoveredCoordinates[1]}
                    r="3"
                    fill="#fff"
                    stroke={color}
                    strokeWidth="1.5"
                    vectorEffect="non-scaling-stroke"
                  />
                </>
              )}
              <circle
                cx={points.length === 1 ? 50 : 100}
                cy={44 - ((points.at(-1) - Math.min(0, ...points)) / (Math.max(...points) - Math.min(0, ...points) || 1)) * 36}
                r="1.6"
                fill={color}
                vectorEffect="non-scaling-stroke"
              />
            </>
          )}
        </svg>
        {hoveredPoint && (
          <div className="chart-tooltip" style={{ left: `${tooltipPosition}%` }} role="tooltip">
            <strong>{formatter(hoveredPoint.value)}{suffix}</strong>
            <time>{formatDate(hoveredPoint.item.created_at)}</time>
          </div>
        )}
        {points.length === 0 && <span className="chart-empty">Пока нет истории</span>}
      </div>
      <div className="chart-caption">
        <span>{data.length ? formatDate(data[0].created_at) : "—"}</span>
        <span>{data.length ? formatDate(data.at(-1).created_at) : "—"}</span>
      </div>
    </article>
  );
}

function LoginPage({ onLogin, error }) {
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    await onLogin(login, password);
    setBusy(false);
  };

  return (
    <main className="login-page">
      <form className="login-card" onSubmit={submit}>
        <div className="brand-mark">A</div>
        <p className="eyebrow">ПЛАТФОРМА МОНИТОРИНГА</p>
        <h1>ASPS Cloud</h1>
        <p className="muted">Войдите, чтобы просматривать состояние устройств.</p>
        <label>
          Логин
          <input value={login} onChange={(event) => setLogin(event.target.value)} autoComplete="username" required />
        </label>
        <label>
          Пароль
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            required
          />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="button button-primary button-wide" disabled={busy}>
          {busy ? "Входим..." : "Войти"}
        </button>
        <span className="login-footnote">Защищённый доступ администратора</span>
      </form>
    </main>
  );
}

function App() {
  const [token, setToken] = useState(() => localStorage.getItem("asps_cloud_token"));
  const [summary, setSummary] = useState(null);
  const [devices, setDevices] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [details, setDetails] = useState(null);
  const [activeTab, setActiveTab] = useState("overview");
  const [journalFilter, setJournalFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [loadError, setLoadError] = useState("");
  const [detailError, setDetailError] = useState("");
  const [apiConnected, setApiConnected] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [actionError, setActionError] = useState("");
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [detailRefreshKey, setDetailRefreshKey] = useState(0);
  const [busyDeviceId, setBusyDeviceId] = useState(null);

  const clearSession = () => {
    localStorage.removeItem("asps_cloud_token");
    setToken(null);
    setSummary(null);
    setDevices([]);
    setSelectedId(null);
    setDetails(null);
  };

  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    const load = async () => {
      try {
        const [nextSummary, response] = await Promise.all([
          apiRequest(token, "/api/dashboard"),
          apiRequest(token, "/api/devices?limit=200")
        ]);
        if (!active) return;
        const nextDevices = response.rows || [];
        setSummary(nextSummary);
        setDevices(nextDevices);
        setApiConnected(true);
        setSelectedId((current) => {
          if (current && nextDevices.some((device) => device.id === current)) return current;
          return (nextDevices.find((device) => !["pending", "rejected"].includes(device.status)) || nextDevices[0])?.id || null;
        });
        setLoadError("");
      } catch (error) {
        if (!active) return;
        if (error.status === 401) {
          clearSession();
        } else {
          setApiConnected(false);
          setLoadError(error.message);
        }
      } finally {
        if (active) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    };
    load();
    const timer = setInterval(load, 30000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [token, refreshKey]);

  useEffect(() => {
    if (!token || !selectedId) {
      setDetails(null);
      return undefined;
    }
    let active = true;
    const load = async () => {
      try {
        const [device, metricResponse, eventResponse, errorResponse] = await Promise.all([
          apiRequest(token, `/api/devices/${selectedId}`),
          apiRequest(token, `/api/devices/${selectedId}/metrics?limit=120`),
          apiRequest(token, `/api/devices/${selectedId}/events?limit=200`),
          apiRequest(token, `/api/devices/${selectedId}/errors?limit=200`)
        ]);
        if (!active) return;
        setDetails({
          device,
          metrics: (metricResponse.rows || []).reverse(),
          events: eventResponse.rows || [],
          errors: errorResponse.rows || []
        });
        setDetailError("");
      } catch (error) {
        if (!active) return;
        if (error.status === 401) clearSession();
        else setDetailError(error.message);
      } finally {
        if (active) setDetailLoading(false);
      }
    };
    setDetailLoading(true);
    load();
    const timer = setInterval(load, 30000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [token, selectedId, detailRefreshKey]);

  const handleLogin = async (login, password) => {
    setLoginError("");
    try {
      const response = await fetch(`${apiBase}/api/dashboard/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ login, password })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Не удалось войти");
      localStorage.setItem("asps_cloud_token", result.token);
      setToken(result.token);
      setLoading(true);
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

  const filteredDevices = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return devices.filter((device) => {
      const status = device.live_status || device.status;
      const matchesSearch = !needle || `${device.name || ""} ${device.device_code}`.toLowerCase().includes(needle);
      const matchesStatus = statusFilter === "all" || status === statusFilter;
      return matchesSearch && matchesStatus;
    });
  }, [devices, search, statusFilter]);

  const selectedDevice = details?.device || devices.find((device) => device.id === selectedId);
  const latestMetric = details?.metrics?.at(-1);
  const currentCpu = latestMetric?.cpu_usage ?? selectedDevice?.cpu_usage;
  const ramTotal = latestMetric?.ram_total ?? selectedDevice?.ram_total;
  const ramUsed = latestMetric?.ram_used ?? selectedDevice?.ram_used;
  const currentRam = Number(ramTotal) > 0 ? (Number(ramUsed) / Number(ramTotal)) * 100 : null;
  const currentDisk = latestMetric?.disk_usage ?? selectedDevice?.disk_usage;
  const currentTemperature = latestMetric?.cpu_temperature ?? selectedDevice?.cpu_temperature;

  const journal = useMemo(() => {
    if (!details) return [];
    return [
      ...details.events.map((entry) => ({ ...entry, kind: "event", occurredAt: entry.event_time })),
      ...details.errors.map((entry) => ({ ...entry, kind: "error", occurredAt: entry.event_time }))
    ]
      .filter((entry) => journalFilter === "all" || entry.kind === journalFilter)
      .sort((a, b) => new Date(b.occurredAt) - new Date(a.occurredAt));
  }, [details, journalFilter]);

  if (!token) return <LoginPage onLogin={handleLogin} error={loginError} />;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="/">
          <span className="brand-mark">A</span>
          <span><strong>ASPS</strong><small>Cloud Monitor</small></span>
        </a>
        <div className="sidebar-label">РАБОЧЕЕ ПРОСТРАНСТВО</div>
        <button className="nav-item nav-item-active">
          <span className="nav-icon">◫</span> Обзор
        </button>
        <div className="sidebar-section">
          <span className="sidebar-label">УСТРОЙСТВА</span>
          <span className="sidebar-count">{summary?.total || 0}</span>
        </div>
        <div className="sidebar-device-list">
          {devices.slice(0, 6).map((device) => (
            <button
              key={device.id}
              className={`sidebar-device ${selectedId === device.id ? "sidebar-device-active" : ""}`}
              onClick={() => setSelectedId(device.id)}
            >
              <span className={`tiny-dot dot-${device.live_status || device.status}`} />
              <span className="truncate">{device.name || device.device_code}</span>
            </button>
          ))}
          {devices.length === 0 && <span className="sidebar-empty">Пока нет устройств</span>}
        </div>
        <div className="sidebar-bottom">
          <span className="connection-indicator">
            <span className={`tiny-dot ${apiConnected ? "dot-online" : "dot-offline"}`} />
            {apiConnected ? "Cloud подключён" : loading ? "Подключение…" : "Нет связи с Cloud"}
          </span>
          <button className="logout-button" onClick={clearSession}>Выйти из аккаунта</button>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumb"><span>ASPS Cloud</span><span className="breadcrumb-divider">/</span><strong>Обзор</strong></div>
          <div className="topbar-actions">
            <span className="last-updated">Автообновление · 30 сек</span>
            <button
              className="button button-secondary"
              onClick={() => {
                setRefreshing(true);
                setRefreshKey((current) => current + 1);
              }}
              disabled={refreshing}
            >
              <span className={refreshing ? "refresh-icon spin" : "refresh-icon"}>↻</span>
              Обновить
            </button>
            <button className="avatar-button" title="Выйти" onClick={clearSession}>AS</button>
          </div>
        </header>

        <div className="page-content">
          <section className="page-heading">
            <div>
              <p className="eyebrow">МОНИТОРИНГ СИСТЕМЫ</p>
              <h1>Обзор</h1>
              <p className="muted">Состояние подключённых ASPS-устройств в реальном времени.</p>
            </div>
            <div className="heading-status">
              <span className={`tiny-dot ${apiConnected ? "dot-online" : "dot-offline"}`} />
              {apiConnected ? "Система работает" : loading ? "Подключение…" : "Нет связи"}
            </div>
          </section>

          {loadError && <div className="alert alert-error" role="alert">{loadError}</div>}
          {actionError && <div className="alert alert-error" role="alert">{actionError}</div>}

          <section className="summary-grid">
            <SummaryCard label="Всего устройств" value={summary?.total ?? "—"} note="Зарегистрировано в Cloud" mark="01" />
            <SummaryCard label="В сети" value={summary?.online ?? "—"} note="Связь за последние 5 минут" mark="02" tone="green" />
            <SummaryCard label="Не в сети" value={summary?.offline ?? "—"} note="Нет свежих отчётов" mark="03" tone="amber" />
            <SummaryCard label="Ожидают подтверждения" value={summary?.pending ?? "—"} note="Новые устройства" mark="04" tone="blue" />
            <SummaryCard label="Неисправности" value={summary?.faults ?? "—"} note="По данным датчиков" mark="05" tone="amber" />
          </section>

          <section className="workspace-grid">
            <section className="panel device-panel">
              <div className="panel-heading">
                <div>
                  <h2>Устройства</h2>
                  <p className="muted">{filteredDevices.length} из {devices.length}</p>
                </div>
              </div>
              <div className="device-tools">
                <label className="search-field">
                  <span className="search-icon">⌕</span>
                  <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Поиск по имени или коду" />
                </label>
                <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Фильтр по статусу">
                  <option value="all">Все статусы</option>
                  <option value="online">В сети</option>
                  <option value="offline">Не в сети</option>
                  <option value="pending">Ожидают</option>
                  <option value="approved">Одобрены</option>
                  <option value="rejected">Отклонены</option>
                </select>
              </div>
              <div className="device-list">
                {loading ? (
                  <div className="empty-state">Загружаем устройства…</div>
                ) : filteredDevices.length === 0 ? (
                  <div className="empty-state">
                    <span className="empty-mark">—</span>
                    <strong>{devices.length ? "Ничего не найдено" : "Устройства ещё не подключены"}</strong>
                    <span>{devices.length ? "Измените поисковый запрос или фильтр." : "После регистрации устройства появятся здесь."}</span>
                  </div>
                ) : filteredDevices.map((device) => (
                  <div key={device.id} className={`device-entry ${selectedId === device.id ? "device-entry-selected" : ""}`}>
                    <button className="device-entry-main" onClick={() => setSelectedId(device.id)}>
                      <span className={`device-symbol symbol-${device.live_status || device.status}`}>
                        {(device.name || "A").slice(0, 1).toUpperCase()}
                      </span>
                      <span className="device-entry-info">
                        <strong>{device.name || "Без имени"}</strong>
                        <small>{device.device_code}</small>
                      </span>
                      <span className="device-entry-data">
                        <StatusBadge status={device.live_status || device.status} />
                        <small>Последняя связь: {formatDate(device.last_seen)}</small>
                      </span>
                      <span className="device-entry-metrics">
                        <span>CPU <strong>{formatPercent(device.cpu_usage)}</strong></span>
                        <span>RAM <strong>{formatBytes(device.ram_used)}</strong></span>
                      </span>
                      <span className="row-chevron">›</span>
                    </button>
                    {device.status === "pending" && (
                      <div className="enrollment-actions">
                        <span>Проверьте MAC-адрес перед подтверждением.</span>
                        <div>
                          <button
                            className="button button-primary button-small"
                            onClick={() => handleEnrollment(device, "approve")}
                            disabled={busyDeviceId === device.id}
                          >
                            {busyDeviceId === device.id ? "…" : "Одобрить"}
                          </button>
                          <button
                            className="button button-danger button-small"
                            onClick={() => handleEnrollment(device, "reject")}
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

            <section className="panel detail-panel">
              {!selectedDevice ? (
                <div className="empty-state detail-empty">
                  <span className="empty-mark">↖</span>
                  <strong>Выберите устройство</strong>
                  <span>Здесь появятся графики телеметрии и журнал событий.</span>
                </div>
              ) : (
                <>
                  <div className="detail-heading">
                    <div className="detail-device-identity">
                      <span className={`device-symbol device-symbol-large symbol-${selectedDevice.live_status || selectedDevice.status}`}>
                        {(selectedDevice.name || "A").slice(0, 1).toUpperCase()}
                      </span>
                      <div>
                        <div className="detail-title-line">
                          <h2>{selectedDevice.name || "Без имени"}</h2>
                          <StatusBadge status={selectedDevice.live_status || selectedDevice.status} />
                        </div>
                        <span className="device-code">{selectedDevice.device_code}</span>
                      </div>
                    </div>
                    <button className="icon-button" title="Обновить телеметрию" onClick={() => setDetailRefreshKey((current) => current + 1)}>
                      ↻
                    </button>
                  </div>
                  <div className="detail-tabs">
                    <button className={activeTab === "overview" ? "tab-active" : ""} onClick={() => setActiveTab("overview")}>Обзор</button>
                    <button className={activeTab === "journal" ? "tab-active" : ""} onClick={() => setActiveTab("journal")}>
                      Журнал <span className="tab-count">{(details?.events.length || 0) + (details?.errors.length || 0)}</span>
                    </button>
                  </div>
                  {detailError && <div className="alert alert-error detail-alert" role="alert">{detailError}</div>}
                  {detailLoading && !details ? (
                    <div className="empty-state">Загружаем данные устройства…</div>
                  ) : activeTab === "overview" ? (
                    <div className="detail-body">
                      <div className="device-facts">
                        <Fact label="Активные датчики" value={`${selectedDevice.active_sensor_count ?? "—"} / ${selectedDevice.sensor_count ?? "—"}`} />
                        <Fact label="Ошибки датчиков" value={selectedDevice.faulty_sensor_count ?? 0} />
                        <Fact label="Версия ASPS" value={selectedDevice.asps_version || "—"} />
                        <Fact label="Работает" value={latestMetric?.uptime_seconds != null ? `${Math.floor(latestMetric.uptime_seconds / 3600)} ч` : "—"} />
                      </div>
                      <div className="charts-heading">
                        <div><h3>История показателей</h3><span className="muted">Последние {details?.metrics.length || 0} измерений</span></div>
                        {detailLoading && <span className="subtle-spinner">Обновление</span>}
                      </div>
                      <div className="charts-grid">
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
                      <div className="detail-footer">
                        <span>RAM: {formatBytes(ramUsed)} / {formatBytes(ramTotal)}</span>
                        <span>Диск: {formatPercent(currentDisk)}</span>
                        <span>Температура: {currentTemperature == null ? "—" : `${Number(currentTemperature).toFixed(1)}°C`}</span>
                        <span>CPU: {formatPercent(currentCpu)}</span>
                        {currentRam != null && <span>RAM: {formatPercent(currentRam)}</span>}
                      </div>
                    </div>
                  ) : (
                    <Journal
                      entries={journal}
                      filter={journalFilter}
                      onFilterChange={setJournalFilter}
                    />
                  )}
                </>
              )}
            </section>
          </section>
        </div>
      </main>
    </div>
  );
}

function SummaryCard({ label, value, note, mark, tone = "slate" }) {
  return (
    <article className="summary-card">
      <div className={`summary-mark summary-${tone}`}>{mark}</div>
      <div className="summary-copy">
        <span>{label}</span>
        <strong>{value}</strong>
        <small>{note}</small>
      </div>
    </article>
  );
}

function Fact({ label, value }) {
  return (
    <div className="fact">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function Journal({ entries, filter, onFilterChange }) {
  return (
    <div className="journal">
      <div className="journal-toolbar">
        <div><h3>Журнал устройства</h3><span className="muted">События и ошибки по времени</span></div>
        <div className="filter-pills">
          {[
            ["all", "Все"],
            ["event", "События"],
            ["error", "Ошибки"]
          ].map(([value, label]) => (
            <button key={value} className={filter === value ? "filter-pill-active" : ""} onClick={() => onFilterChange(value)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {entries.length === 0 ? (
        <div className="empty-state journal-empty">
          <span className="empty-mark">≡</span>
          <strong>Записей пока нет</strong>
          <span>Новые события и ошибки появятся здесь после синхронизации.</span>
        </div>
      ) : (
        <div className="journal-list">
          {entries.map((entry) => {
            const eventType = entry.error_type || entry.event_type || entry.type || "Запись";
            const tone = entry.kind === "error"
              ? "error"
              : journalTypeTones[String(eventType).toUpperCase()] || "default";
            return (
              <article key={`${entry.kind}-${entry.id}`} className={`journal-entry journal-tone-${tone}`}>
                <span className="journal-rail" />
                <div className="journal-entry-content">
                  <div className="journal-entry-meta">
                    <span className={`journal-kind kind-${entry.kind}`}>{entry.kind === "error" ? "Ошибка" : "Событие"}</span>
                    <span className="journal-type">{eventType}</span>
                    <time>{formatDate(entry.occurredAt)}</time>
                  </div>
                  <p>{entry.message || "Без описания"}</p>
                  {entry.kind === "error" && entry.source && <span className="journal-source">{entry.source}</span>}
                  {(entry.stack || entry.payload) && (
                    <details className="journal-details">
                      <summary>Подробности</summary>
                      {entry.stack && <pre>{entry.stack}</pre>}
                      {entry.payload && <pre>{JSON.stringify(entry.payload, null, 2)}</pre>}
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

createRoot(document.getElementById("root")).render(<App />);
