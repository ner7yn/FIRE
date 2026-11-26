const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");

const configPath = process.env.ASPS_AGENT_CONFIG || "/etc/asps-monitoring-agent/config.json";
const stateDir = process.env.ASPS_AGENT_STATE || "/var/lib/asps-monitoring-agent";
const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
const credentialsPath = path.join(stateDir, "credentials.json");
const cursorsPath = path.join(stateDir, "cursors.json");
const queuePath = path.join(stateDir, "queue.json");
fs.mkdirSync(stateDir, { recursive: true, mode: 0o750 });

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}
function atomicWrite(file, value) {
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(value, null, 2), { mode: 0o600 });
  fs.renameSync(temp, file);
}
function getHardwareIdentity() {
  const candidates = Object.entries(os.networkInterfaces()).flatMap(([name, addresses]) =>
    (addresses || [])
      .filter((address) => !address.internal && /^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/i.test(address.mac))
      .map((address) => ({
        name,
        mac: address.mac.toLowerCase(),
        wireless: /^(wl|wlan)/i.test(name) ||
          fs.existsSync(path.join("/sys/class/net", name, "wireless"))
      }))
  ).filter(({ mac }) => !/^0{2}(:0{2}){5}$|^ff(:ff){5}$/i.test(mac));
  const wifi = candidates.find((candidate) => candidate.wireless);
  const ethernet = candidates.find((candidate) => /^(eth|en)/i.test(candidate.name));
  const selected = wifi || ethernet || candidates[0];
  if (!selected) {
    throw new Error("Не удалось определить MAC-адрес сетевого интерфейса");
  }
  const normalizedMac = selected.mac.replace(/:/g, "");
  return {
    deviceId: `mac-${normalizedMac}`,
    deviceName: `ASPS-${normalizedMac.slice(-4).toUpperCase()}`
  };
}
const credentials = readJson(credentialsPath, {});
const useMacGeneratedName = !config.deviceId && !config.deviceName && !config.agentToken;
const needsHardwareIdentity = (!config.deviceId && !credentials.deviceId) ||
  (useMacGeneratedName && !credentials.deviceName);
const hardwareIdentity = needsHardwareIdentity ? getHardwareIdentity() : {};
const deviceId = config.deviceId || credentials.deviceId || hardwareIdentity.deviceId;
const deviceName = config.deviceName || credentials.deviceName ||
  hardwareIdentity.deviceName || config.deviceId || null;
let agentToken = config.agentToken || credentials.agentToken || null;
let enrollmentToken = credentials.enrollmentToken || null;
let enrollmentRejected = credentials.enrollmentRejected === true;
if (!deviceId) throw new Error("deviceId не задан и не удалось определить MAC-адрес");
if (useMacGeneratedName && !deviceName) throw new Error("Не удалось сформировать имя устройства по MAC-адресу");

function saveCredentials() {
  atomicWrite(credentialsPath, {
    deviceId,
    deviceName,
    enrollmentToken,
    agentToken,
    enrollmentRejected
  });
}

let cursors = readJson(cursorsPath, { lastConfirmedEventSequence: 0, lastConfirmedErrorSequence: 0 });
let queue = readJson(queuePath, { events: [], errors: [] });
const intervals = config.intervals || {};
let stopped = false;

async function fetchJson(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(url, {
      ...options,
      headers: Object.assign(
        {
          "content-type": "application/json",
          ...(agentToken ? {
            authorization: `Bearer ${agentToken}`,
            "x-device-code": deviceId
          } : {})
        },
        options.headers || {}
      ),
      signal: controller.signal
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : {};
  } finally {
    clearTimeout(timer);
  }
}

async function localGet(name) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(`${config.localApiUrl}/${name}`, { signal: controller.signal });
    if (!response.ok) throw new Error(`Local API HTTP ${response.status}`);
    return response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function getSystemMetrics() {
  let disk = { total: null, free: null, available: null };
  try {
    const info = fs.statfsSync("/");
    disk = {
      total: info.blocks * info.bsize,
      free: info.bfree * info.bsize,
      available: info.bavail * info.bsize
    };
  } catch {
    disk = { total: null, free: null, available: null };
  }
  const cpus = os.cpus();
  const ramTotal = os.totalmem();
  const ramFree = os.freemem();
  let cpuTemperature = null;
  try {
    const thermal = fs.readFileSync("/sys/class/thermal/thermal_zone0/temp", "utf8");
    const milliDegrees = Number(thermal.trim());
    if (Number.isFinite(milliDegrees)) cpuTemperature = milliDegrees / 1000;
  } catch {}
  return {
    cpuUsage: null,
    ramTotal,
    ramUsed: ramTotal - ramFree,
    ramFree,
    cpuTemperature,
    diskTotal: disk.total,
    diskUsed: disk.total == null ? null : disk.total - disk.free,
    diskFree: disk.free,
    diskUsage: disk.total == null ? null : ((disk.total - disk.free) / disk.total) * 100,
    uptimeSeconds: Math.floor(os.uptime())
  };
}

let previousCpu = null;
function cpuUsage() {
  const cpus = os.cpus();
  const totals = cpus.map((cpu) => Object.values(cpu.times).reduce((sum, value) => sum + value, 0));
  const idle = cpus.map((cpu) => cpu.times.idle);
  if (!previousCpu) {
    previousCpu = { totals, idle };
    return null;
  }
  const values = totals.map((total, index) => {
    const totalDelta = total - previousCpu.totals[index];
    const idleDelta = idle[index] - previousCpu.idle[index];
    return totalDelta ? (1 - idleDelta / totalDelta) * 100 : 0;
  });
  previousCpu = { totals, idle };
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

async function syncIncrement(name, endpoint, cursorKey) {
  const response = await localGet(name);
  const key = name.startsWith("events") ? "events" : "errors";
  const responseRows = Array.isArray(response[key]) ? response[key] : [];
  const unmapped = responseRows.map((row) => ({
    id: row.id,
    sequence: row.sequence,
    eventType: row.event_type,
    errorType: row.error_type,
    message: row.message,
    source: row.source,
    stack: row.stack,
    payload: row.payload,
    eventTime: row.eventTime
  }));
  queue[key].push(...unmapped);
  queue[key] = queue[key].filter((row, index, all) =>
    all.findIndex((candidate) => candidate.id === row.id) === index
  ).slice(-5000);
  atomicWrite(queuePath, queue);
  if (!queue[key].length) return;
  const ack = await fetchJson(`${config.serverUrl}/api/agent/v1/${endpoint}`, {
    method: "POST",
    body: JSON.stringify({ rows: queue[key].slice(0, 500) })
  });
  const confirmed = Number(ack.confirmedSequence || 0);
  if (confirmed > 0) {
    cursors[cursorKey] = confirmed;
    queue[key] = queue[key].filter((row) => row.sequence > confirmed);
    atomicWrite(cursorsPath, cursors);
    atomicWrite(queuePath, queue);
  }
}

async function report() {
  const snapshot = await localGet("snapshot");
  if (useMacGeneratedName && snapshot.device?.nameSource !== "custom") {
    snapshot.device = {
      ...(snapshot.device || {}),
      name: deviceName,
      nameSource: "automatic"
    };
  }
  const systemMetrics = await getSystemMetrics();
  systemMetrics.cpuUsage = cpuUsage();
  await fetchJson(`${config.serverUrl}/api/agent/v1/report`, {
    method: "POST",
    body: JSON.stringify({
      deviceId,
      aspsVersion: snapshot.aspsVersion,
      agentVersion: "1.0.0",
      systemMetrics,
      snapshot
    })
  });
  console.log(`[AGENT] Report accepted by Cloud for ${deviceId}`);
}

async function enroll() {
  if (!enrollmentToken) {
    enrollmentToken = crypto.randomBytes(32).toString("hex");
    saveCredentials();
  }
  const enrollment = { deviceCode: deviceId, name: deviceName, requestToken: enrollmentToken };
  const request = await fetchJson(`${config.serverUrl}/api/agent/v1/enroll/request`, {
    method: "POST",
    body: JSON.stringify(enrollment)
  });
  if (request.status === "rejected") {
    enrollmentRejected = true;
    saveCredentials();
    console.error(`[AGENT] Enrollment rejected by Cloud for ${deviceId}`);
    return;
  }
  const result = await fetchJson(`${config.serverUrl}/api/agent/v1/enroll/poll`, {
    method: "POST",
    body: JSON.stringify(enrollment)
  });
  if (result.status === "rejected") {
    enrollmentRejected = true;
    saveCredentials();
    console.error(`[AGENT] Enrollment rejected by Cloud for ${deviceId}`);
    return;
  }
  if (result.token) {
    agentToken = result.token;
    saveCredentials();
    console.log(`[AGENT] Enrollment approved; token saved for ${deviceId}`);
  } else {
    console.log(`[AGENT] Waiting for Cloud approval for ${deviceId}`);
  }
}

function jitter(base) {
  return base * (0.8 + Math.random() * 0.4);
}

async function safeRun(task) {
  try { await task(); } catch (error) {
    console.error(`[AGENT] ${error.message}`);
  }
}

async function tick() {
  if (!agentToken) {
    if (!enrollmentRejected) await safeRun(enroll);
    return;
  }
  await safeRun(report);
  await safeRun(() => syncIncrement(`events?after=${cursors.lastConfirmedEventSequence}&limit=500`, "events", "lastConfirmedEventSequence"));
  await safeRun(() => syncIncrement(`errors?after=${cursors.lastConfirmedErrorSequence}&limit=500`, "errors", "lastConfirmedErrorSequence"));
}

const heartbeat = setInterval(tick, jitter(Number(intervals.heartbeat || 30000)));
const diskInterval = setInterval(async () => safeRun(report), jitter(Number(intervals.diskMetrics || 300000)));
tick();

async function shutdown(signal) {
  if (stopped) return;
  stopped = true;
  clearInterval(heartbeat);
  clearInterval(diskInterval);
  atomicWrite(cursorsPath, cursors);
  atomicWrite(queuePath, queue);
  console.log(`[AGENT] Stopped by ${signal}`);
  process.exit(0);
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
