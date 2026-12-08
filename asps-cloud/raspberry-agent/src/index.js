const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { execFile } = require("child_process");
const { promisify } = require("util");
const { Readable, Transform } = require("stream");
const { pipeline } = require("stream/promises");

const configPath = process.env.ASPS_AGENT_CONFIG || "/etc/asps-monitoring-agent/config.json";
const stateDir = process.env.ASPS_AGENT_STATE || "/var/lib/asps-monitoring-agent";
const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
const execFileAsync = promisify(execFile);
const credentialsPath = path.join(stateDir, "credentials.json");
const cursorsPath = path.join(stateDir, "cursors.json");
const queuePath = path.join(stateDir, "queue.json");
const firmwareDir = path.join(stateDir, "firmware");
fs.mkdirSync(stateDir, { recursive: true, mode: 0o750 });
fs.mkdirSync(firmwareDir, { recursive: true, mode: 0o750 });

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

let cursors = {
  lastConfirmedEventSequence: 0,
  lastConfirmedErrorSequence: 0,
  agentErrorSequence: 0,
  ...readJson(cursorsPath, {})
};
let queue = {
  events: [],
  errors: [],
  agentErrors: [],
  ...readJson(queuePath, {})
};
queue.agentErrors ||= [];
queue.firmwareReceipts ||= [];
queue.firmwareFiles ||= [];
const intervals = config.intervals || {};
const recentAgentErrors = new Map();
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

async function localPost(name, body) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(`${config.localApiUrl}/${name}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`Local API HTTP ${response.status}: ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : {};
  } finally {
    clearTimeout(timer);
  }
}

function redactErrorText(value) {
  return String(value)
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, "$1[REDACTED]")
    .replace(
      /\b(password|passwd|token|secret|api[_-]?key)(\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;]+)/gi,
      "$1$2[REDACTED]"
    );
}

async function readSystemJournal(args) {
  const result = await execFileAsync("/usr/bin/journalctl", args, {
    timeout: 20000,
    maxBuffer: 16 * 1024 * 1024
  });
  const output = `${result.stdout || ""}\n${result.stderr || ""}`;
  if (/insufficient permissions|permission denied/i.test(output)) {
    throw new Error("Нет доступа к системному журналу; добавьте сервису группу systemd-journal");
  }
  return result.stdout;
}

function enqueueAgentErrors(errors) {
  const queuedIds = new Set(queue.agentErrors.map((row) => row.id));
  let added = false;
  for (const error of errors) {
    if (queuedIds.has(error.id)) continue;
    const sequence = Math.max(Date.now(), Number(cursors.agentErrorSequence || 0) + 1);
    cursors.agentErrorSequence = sequence;
    queue.agentErrors.push({ ...error, sequence });
    queuedIds.add(error.id);
    added = true;
  }
  if (!added) return;
  atomicWrite(queuePath, queue);
  atomicWrite(cursorsPath, cursors);
}

function recordAgentError(task, error) {
  const normalizedError = error instanceof Error ? error : new Error(String(error));
  const message = redactErrorText(`${task}: ${normalizedError.message}`).slice(0, 2000);
  const key = `${task}\u0000${message}`;
  const now = Date.now();
  if (now - (recentAgentErrors.get(key) || 0) < 300000) return;
  recentAgentErrors.set(key, now);
  enqueueAgentErrors([{
    id: crypto.randomUUID(),
    source: "raspberry-agent",
    errorType: "AGENT_TASK_FAILURE",
    message,
    stack: normalizedError.stack ? redactErrorText(normalizedError.stack).slice(0, 8000) : null,
    payload: { task },
    eventTime: new Date(now).toISOString()
  }]);
}

let collectingSystemJournal = false;
async function collectSystemJournalErrors() {
  if (collectingSystemJournal) return;
  collectingSystemJournal = true;
  try {
    const args = [
      "--priority=err",
      "--output=json",
      "--no-pager",
      ...(cursors.raspberryJournalCursor
        ? [`--after-cursor=${cursors.raspberryJournalCursor}`]
        : [])
    ];
    let stdout;
    try {
      stdout = await readSystemJournal(args);
    } catch (error) {
      if (cursors.raspberryJournalCursor &&
          /\bcursor\b/i.test(`${error.message} ${error.stderr || ""}`)) {
        cursors.raspberryJournalCursor = null;
        atomicWrite(cursorsPath, cursors);
        stdout = await readSystemJournal([
          "--priority=err",
          "--output=json",
          "--no-pager"
        ]);
      } else {
        throw error;
      }
    }
    const errors = [];
    let newestCursor = null;
    for (const line of stdout.split(/\r?\n/)) {
      if (!line) continue;
      const entry = JSON.parse(line);
      const cursor = entry.__CURSOR;
      if (typeof cursor !== "string" || !cursor) continue;
      const priority = Number(entry.PRIORITY);
      if (!Number.isInteger(priority) || priority < 0 || priority > 3) continue;
      const realtime = Number(entry.__REALTIME_TIMESTAMP);
      const eventTime = Number.isFinite(realtime)
        ? new Date(Math.floor(realtime / 1000)).toISOString()
        : new Date().toISOString();
      const message = redactErrorText(typeof entry.MESSAGE === "string"
        ? entry.MESSAGE
        : JSON.stringify(entry.MESSAGE ?? "System journal error"));
      errors.push({
        id: crypto.createHash("sha256").update(cursor).digest("hex"),
        source: String(entry._SYSTEMD_UNIT || entry.SYSLOG_IDENTIFIER || entry._COMM || "raspberry-system"),
        errorType: `SYSTEMD_PRIORITY_${priority}`,
        message: message.slice(0, 2000),
        stack: null,
        payload: {
          priority,
          unit: entry._SYSTEMD_UNIT || null,
          identifier: entry.SYSLOG_IDENTIFIER || null,
          pid: entry._PID || null
        },
        eventTime
      });
      newestCursor = cursor;
    }

    enqueueAgentErrors(errors);
    if (newestCursor) {
      cursors.raspberryJournalCursor = newestCursor;
      atomicWrite(cursorsPath, cursors);
    }
  } finally {
    collectingSystemJournal = false;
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
  } catch { }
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
  const key = name.startsWith("events") ? "events" : "errors";
  const base = name.split("?")[0];
  let response = await localGet(name);
  let responseRows = Array.isArray(response[key]) ? response[key] : [];
  const cursor = Number(cursors[cursorKey]) || 0;
  if (!responseRows.length && cursor > 0) {
    // The local journal may have been recreated or restored, leaving the saved
    // cursor ahead of the local sequence. Rewind it, otherwise new rows never
    // match after=...; the cloud deduplicates by uid, so resending is safe.
    const probe = await localGet(`${base}?after=${Math.max(cursor - 1, 0)}&limit=1`);
    if (Array.isArray(probe[key]) && probe[key].length === 0) {
      console.warn(`[AGENT] ${key} cursor ${cursor} is ahead of local sequence; resetting cursor`);
      cursors[cursorKey] = 0;
      atomicWrite(cursorsPath, cursors);
      response = await localGet(name.replace(/([?&])after=\d+/, "$1after=0"));
      responseRows = Array.isArray(response[key]) ? response[key] : [];
    }
  }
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
    console.log(`[AGENT] ${key} synced up to sequence ${confirmed}`);
  }
}

async function syncAgentErrors() {
  if (!queue.agentErrors.length) return;
  const ack = await fetchJson(`${config.serverUrl}/api/agent/v1/errors`, {
    method: "POST",
    body: JSON.stringify({ rows: queue.agentErrors.slice(0, 500) })
  });
  const confirmed = Number(ack.confirmedSequence || 0);
  if (confirmed > 0) {
    queue.agentErrors = queue.agentErrors.filter((row) => row.sequence > confirmed);
    atomicWrite(queuePath, queue);
  }
}

const MAX_FIRMWARE_SIZE = 128 * 1024 * 1024;
const FIRMWARE_RETENTION_MS = 5 * 60 * 1000;
let syncingFirmware = false;
const firmwareCleanupTimers = new Map();

function scheduleFirmwareCleanup(file) {
  const previous = firmwareCleanupTimers.get(file.updateId);
  if (previous) clearTimeout(previous);
  const delay = Math.max(0, Number(file.deleteAt) - Date.now());
  const timer = setTimeout(() => {
    firmwareCleanupTimers.delete(file.updateId);
    safeRun(cleanupExpiredFirmware, "firmware cleanup");
  }, delay);
  firmwareCleanupTimers.set(file.updateId, timer);
}

function isValidFirmwareMetadata(update) {
  return update &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(update.id) &&
    typeof update.fileName === "string" &&
    update.fileName.length > 0 &&
    Buffer.byteLength(update.fileName, "utf8") <= 255 &&
    !/[\\/\u0000-\u001f\u007f]/.test(update.fileName) &&
    Number.isSafeInteger(update.size) &&
    update.size > 0 &&
    update.size <= MAX_FIRMWARE_SIZE &&
    /^[a-f0-9]{64}$/i.test(update.sha256);
}

function getFirmwareLocalName(update) {
  const extension = path.extname(update.fileName).toLowerCase();
  return `${update.id}${/^\.[a-z0-9]{1,10}$/.test(extension) ? extension : ".firmware"}`;
}

async function downloadFirmware(update) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15 * 60 * 1000);
  const temporaryPath = path.join(firmwareDir, `${update.id}.${crypto.randomUUID()}.tmp`);
  const localName = getFirmwareLocalName(update);
  const destinationPath = path.join(firmwareDir, localName);
  const hash = crypto.createHash("sha256");
  let downloadedBytes = 0;
  try {
    const response = await fetch(
      `${config.serverUrl}/api/agent/v1/firmware/${encodeURIComponent(update.id)}/download`,
      {
        headers: {
          authorization: `Bearer ${agentToken}`,
          "x-device-code": deviceId
        },
        signal: controller.signal
      }
    );
    if (!response.ok) {
      const text = await response.text();
      throw new Error(`Firmware download HTTP ${response.status}: ${text.slice(0, 300)}`);
    }
    if (!response.body) throw new Error("Cloud вернул пустой поток прошивки");

    const verifier = new Transform({
      transform(chunk, _encoding, callback) {
        downloadedBytes += chunk.length;
        if (downloadedBytes > update.size || downloadedBytes > MAX_FIRMWARE_SIZE) {
          callback(new Error("Размер загруженной прошивки превышает ожидаемый"));
          return;
        }
        hash.update(chunk);
        callback(null, chunk);
      }
    });
    await pipeline(
      Readable.fromWeb(response.body),
      verifier,
      fs.createWriteStream(temporaryPath, { flags: "wx", mode: 0o600 })
    );
    const actualHash = hash.digest("hex");
    if (downloadedBytes !== update.size || actualHash !== update.sha256.toLowerCase()) {
      throw new Error("Контрольная сумма или размер прошивки не совпадает");
    }
    fs.renameSync(temporaryPath, destinationPath);
    return { localName, path: destinationPath };
  } catch (error) {
    try { fs.unlinkSync(temporaryPath); } catch (cleanupError) {
      if (cleanupError.code !== "ENOENT") throw cleanupError;
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function flushFirmwareReceipts() {
  for (const receipt of queue.firmwareReceipts) {
    try {
      await localPost("firmware-received", receipt);
      queue.firmwareReceipts = queue.firmwareReceipts.filter((item) => item.updateId !== receipt.updateId);
      atomicWrite(queuePath, queue);
    } catch (error) {
      console.error(`[AGENT] Could not add firmware event to local journal: ${error.message}`);
    }
  }
}

async function cleanupExpiredFirmware() {
  const retained = [];
  for (const file of queue.firmwareFiles) {
    if (Date.now() < Number(file.deleteAt)) {
      retained.push(file);
      continue;
    }
    if (path.basename(file.localName) !== file.localName) {
      recordAgentError("firmware cleanup", new Error("Некорректный путь сохранён в очереди прошивок"));
      retained.push(file);
      continue;
    }
    try {
      await fs.promises.unlink(path.join(firmwareDir, file.localName));
      const timer = firmwareCleanupTimers.get(file.updateId);
      if (timer) clearTimeout(timer);
      firmwareCleanupTimers.delete(file.updateId);
    } catch (error) {
      if (error.code !== "ENOENT") {
        recordAgentError("firmware cleanup", error);
        retained.push(file);
      } else {
        const timer = firmwareCleanupTimers.get(file.updateId);
        if (timer) clearTimeout(timer);
        firmwareCleanupTimers.delete(file.updateId);
      }
    }
  }
  if (retained.length !== queue.firmwareFiles.length) {
    queue.firmwareFiles = retained;
    atomicWrite(queuePath, queue);
  }
}

async function syncFirmware() {
  if (syncingFirmware || !agentToken) return;
  syncingFirmware = true;
  try {
    await cleanupExpiredFirmware();
    await flushFirmwareReceipts();

    const response = await fetchJson(`${config.serverUrl}/api/agent/v1/firmware/pending`);
    const update = response.update;
    if (!update) return;
    if (!isValidFirmwareMetadata(update)) {
      throw new Error("Cloud вернул некорректные данные прошивки");
    }

    let localFile = queue.firmwareFiles.find((file) => file.updateId === update.id);
    if (!localFile || !fs.existsSync(path.join(firmwareDir, localFile.localName))) {
      const downloaded = await downloadFirmware(update);
      localFile = {
        updateId: update.id,
        localName: downloaded.localName,
        deleteAt: Date.now() + FIRMWARE_RETENTION_MS
      };
      queue.firmwareFiles = queue.firmwareFiles.filter((file) => file.updateId !== update.id);
      queue.firmwareFiles.push(localFile);
      scheduleFirmwareCleanup(localFile);
      if (!queue.firmwareReceipts.some((receipt) => receipt.updateId === update.id)) {
        queue.firmwareReceipts.push({
          updateId: update.id,
          fileName: update.fileName,
          size: update.size,
          sha256: update.sha256.toLowerCase()
        });
      }
      atomicWrite(queuePath, queue);
      console.log(`[AGENT] Firmware saved to ${path.join(firmwareDir, localFile.localName)}`);
      await flushFirmwareReceipts();
    }

    await fetchJson(`${config.serverUrl}/api/agent/v1/firmware/${encodeURIComponent(update.id)}/received`, {
      method: "POST",
      body: JSON.stringify({ size: update.size, sha256: update.sha256.toLowerCase() })
    });
    console.log(`[AGENT] Firmware receipt confirmed by Cloud: ${update.fileName}`);
  } finally {
    syncingFirmware = false;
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
    cursors = {
      ...cursors,
      lastConfirmedEventSequence: 0,
      lastConfirmedErrorSequence: 0,
      raspberryJournalCursor: null
    };
    atomicWrite(cursorsPath, cursors);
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

async function safeRun(task, taskName = "agent task") {
  try { await task(); } catch (error) {
    console.error(`[AGENT] ${error.message}`);
    try {
      recordAgentError(taskName, error);
    } catch (recordError) {
      console.error(`[AGENT] Could not queue error report: ${recordError.message}`);
    }
  }
}

async function tick() {
  if (!agentToken) {
    if (!enrollmentRejected) await safeRun(enroll, "enrollment");
    return;
  }
  await safeRun(report, "cloud report");
  await safeRun(syncAgentErrors, "agent error sync");
  await safeRun(syncFirmware, "firmware delivery");
  await safeRun(() => syncIncrement(`events?after=${cursors.lastConfirmedEventSequence}&limit=500`, "events", "lastConfirmedEventSequence"), "event sync");
  await safeRun(() => syncIncrement(`errors?after=${cursors.lastConfirmedErrorSequence}&limit=500`, "errors", "lastConfirmedErrorSequence"), "backend error sync");
}

const heartbeat = setInterval(tick, jitter(Number(intervals.heartbeat || 30000)));
const diskInterval = setInterval(
  async () => safeRun(report, "cloud report"),
  jitter(Number(intervals.diskMetrics || 300000))
);
const journalInterval = setInterval(
  () => safeRun(collectSystemJournalErrors, "system journal"),
  60000
);
for (const file of queue.firmwareFiles) scheduleFirmwareCleanup(file);
const firmwareCleanupInterval = setInterval(
  () => safeRun(cleanupExpiredFirmware, "firmware cleanup"),
  15000
);
safeRun(collectSystemJournalErrors, "system journal");
tick();

process.on("uncaughtException", (error) => {
  console.error(`[AGENT] Uncaught exception: ${error.message}`);
  try {
    recordAgentError("uncaught exception", error);
  } catch (recordError) {
    console.error(`[AGENT] Could not queue uncaught exception: ${recordError.message}`);
  }
  process.exit(1);
});

process.on("unhandledRejection", (reason) => {
  const error = reason instanceof Error ? reason : new Error(String(reason));
  console.error(`[AGENT] Unhandled rejection: ${error.message}`);
  try {
    recordAgentError("unhandled rejection", error);
  } catch (recordError) {
    console.error(`[AGENT] Could not queue unhandled rejection: ${recordError.message}`);
  }
  process.exit(1);
});

async function shutdown(signal) {
  if (stopped) return;
  stopped = true;
  clearInterval(heartbeat);
  clearInterval(diskInterval);
  clearInterval(journalInterval);
  clearInterval(firmwareCleanupInterval);
  for (const timer of firmwareCleanupTimers.values()) clearTimeout(timer);
  firmwareCleanupTimers.clear();
  atomicWrite(cursorsPath, cursors);
  atomicWrite(queuePath, queue);
  console.log(`[AGENT] Stopped by ${signal}`);
  process.exit(0);
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
