require("dotenv").config();
const crypto = require("crypto");
const express = require("express");
const cors = require("cors");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const { Pool } = require("pg");
const { v4: uuid } = require("uuid");

const app = express();
const MAX_FIRMWARE_SIZE = 128 * 1024 * 1024;
if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL не задан. Создайте server/.env на основе server/.env.example.");
}
if (!process.env.JWT_SECRET || process.env.JWT_SECRET === "replace-with-long-random-secret") {
  throw new Error("Задайте уникальный JWT_SECRET в server/.env перед запуском.");
}
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const port = Number(process.env.PORT || 8080);
app.use(cors({ origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(",") : false }));
app.use(express.json({ limit: "1mb" }));

function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function deviceLiveStatusSql(statusColumn, lastSeenColumn, thresholdParameter) {
  return `CASE
    WHEN ${statusColumn}='pending' THEN 'pending'
    WHEN ${statusColumn}='rejected' THEN 'rejected'
    WHEN ${statusColumn}='approved' AND ${lastSeenColumn} IS NULL THEN 'approved'
    WHEN ${lastSeenColumn} >= NOW() - (${thresholdParameter} * INTERVAL '1 minute') THEN 'online'
    ELSE 'offline'
  END`;
}

function auth(req, res, next) {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ message: "Требуется авторизация" });
  }
}

function requireAdmin(req, res, next) {
  if (req.user.role !== "admin") {
    return res.status(403).json({ message: "Только администратор может загружать прошивки" });
  }
  next();
}

function parseFirmwareBody(req, res, next) {
  express.raw({ type: "application/octet-stream", limit: MAX_FIRMWARE_SIZE })(req, res, (error) => {
    if (error?.type === "entity.too.large") {
      return res.status(413).json({ message: "Размер прошивки не должен превышать 128 МБ" });
    }
    if (error) return res.status(400).json({ message: "Не удалось прочитать файл прошивки" });
    next();
  });
}

async function findDeviceByToken(req, res) {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  const code = req.headers["x-device-code"];
  if (!token || !code) {
    res.status(401).json({ message: "Требуется токен и код устройства" });
    return null;
  }
  const result = await pool.query(
    "SELECT * FROM devices WHERE device_code = $1 AND agent_token_hash = $2 AND agent_token_revoked_at IS NULL",
    [String(code).slice(0, 128), hashToken(token)]
  );
  if (!result.rows[0]) {
    res.status(401).json({ message: "Недействительный токен устройства" });
    return null;
  }
  return result.rows[0];
}

app.post("/api/agent/v1/enroll", async (req, res) => {
  const secret = process.env.AGENT_ENROLL_SECRET;
  if (!secret || req.headers["x-enrollment-secret"] !== secret) {
    return res.status(403).json({ message: "Неверный enrollment secret" });
  }
  const code = String(req.body?.deviceCode || "").trim().slice(0, 128);
  const name = req.body?.name ? String(req.body.name).slice(0, 200) : null;
  if (!code) return res.status(400).json({ message: "deviceCode обязателен" });
  const token = crypto.randomBytes(32).toString("hex");
  const id = uuid();
  await pool.query(
    `INSERT INTO devices (id, device_code, name, status, agent_token_hash)
     VALUES ($1,$2,$3,'unknown',$4)
     ON CONFLICT (device_code) DO UPDATE
     SET name=COALESCE(EXCLUDED.name,devices.name), agent_token_hash=EXCLUDED.agent_token_hash,
         agent_token_revoked_at=NULL, updated_at=NOW()
     RETURNING id`,
    [id, code, name, hashToken(token)]
  );
  res.status(201).json({ deviceCode: code, token });
});

app.post("/api/agent/v1/enroll/request", async (req, res) => {
  const code = String(req.body?.deviceCode || "").trim().slice(0, 128);
  const name = String(req.body?.name || "").trim().slice(0, 200);
  const enrollmentToken = String(req.body?.requestToken || "");
  if (!/^[a-zA-Z0-9._:-]{1,128}$/.test(code) || !/^[0-9a-f]{64}$/i.test(enrollmentToken)) {
    return res.status(400).json({ message: "Некорректные данные регистрации устройства" });
  }
  if (!name || /[\u0000-\u001f\u007f]/.test(name)) {
    return res.status(400).json({ message: "Некорректное имя устройства" });
  }

  const enrollmentTokenHash = hashToken(enrollmentToken);
  const inserted = await pool.query(
    `INSERT INTO devices (id, device_code, name, status, enrollment_token_hash, enrollment_requested_at)
     VALUES ($1,$2,$3,'pending',$4,NOW())
     ON CONFLICT (device_code) DO NOTHING
     RETURNING id`,
    [uuid(), code, name, enrollmentTokenHash]
  );
  if (inserted.rowCount) {
    return res.status(202).json({ status: "pending" });
  }

  const existing = await pool.query(
    "SELECT status, enrollment_token_hash FROM devices WHERE device_code=$1",
    [code]
  );
  const device = existing.rows[0];
  if (device?.enrollment_token_hash === enrollmentTokenHash) {
    if (device.status === "pending") {
      await pool.query(
        "UPDATE devices SET name=$1, enrollment_requested_at=NOW(), updated_at=NOW() WHERE device_code=$2",
        [name, code]
      );
    }
    return res.status(202).json({ status: device.status });
  }
  res.status(409).json({
    message: "Устройство с таким MAC уже зарегистрировано или ожидает подтверждения."
  });
});

app.post("/api/agent/v1/enroll/poll", async (req, res) => {
  const code = String(req.body?.deviceCode || "").trim().slice(0, 128);
  const enrollmentToken = String(req.body?.requestToken || "");
  if (!/^[a-zA-Z0-9._:-]{1,128}$/.test(code) || !/^[0-9a-f]{64}$/i.test(enrollmentToken)) {
    return res.status(400).json({ message: "Некорректные данные регистрации устройства" });
  }
  const enrollmentTokenHash = hashToken(enrollmentToken);
  const result = await pool.query(
    `SELECT id, status FROM devices
     WHERE device_code=$1 AND enrollment_token_hash=$2`,
    [code, enrollmentTokenHash]
  );
  const device = result.rows[0];
  if (!device) return res.status(401).json({ message: "Запрос регистрации не найден" });
  if (device.status === "pending") return res.json({ status: "pending" });
  if (device.status === "rejected") return res.json({ status: "rejected" });
  if (!["approved", "online"].includes(device.status)) {
    return res.status(409).json({ message: "Регистрация устройства отклонена" });
  }

  const token = crypto.createHmac("sha256", enrollmentToken)
    .update(`ASPS_AGENT_TOKEN:${code}`)
    .digest("hex");
  await pool.query(
    `UPDATE devices
     SET agent_token_hash=$1, agent_token_revoked_at=NULL, updated_at=NOW()
     WHERE id=$2 AND enrollment_token_hash=$3 AND status IN ('approved','online')`,
    [hashToken(token), device.id, enrollmentTokenHash]
  );
  res.json({ status: device.status, token });
});

app.post("/api/agent/v1/report", async (req, res) => {
  const device = await findDeviceByToken(req, res);
  if (!device) return;
  const body = req.body || {};
  const metrics = body.systemMetrics || body.metrics || {};
  await pool.query(
    `UPDATE devices SET status='online', last_seen=NOW(),
       asps_version=$2, agent_version=$3,
       cpu_usage=$4, ram_total=$5, ram_used=$6, ram_free=$7, cpu_temperature=$8,
       disk_total=$9, disk_used=$10, disk_free=$11, disk_usage=$12, uptime_seconds=$13,
       sensor_count=$14, active_sensor_count=$15, faulty_sensor_count=$16, controller_count=$17,
       snapshot=$18::jsonb, name=COALESCE(NULLIF($19,''),name), updated_at=NOW()
     WHERE id=$1`,
    [
      device.id, body.aspsVersion || null, body.agentVersion || null,
      metrics.cpuUsage ?? null, metrics.ramTotal ?? null, metrics.ramUsed ?? null, metrics.ramFree ?? null,
      metrics.cpuTemperature ?? null, metrics.diskTotal ?? null, metrics.diskUsed ?? null,
      metrics.diskFree ?? null, metrics.diskUsage ?? null, metrics.uptimeSeconds ?? null,
      body.snapshot?.counts?.sensors ?? null, body.snapshot?.counts?.activeSensors ?? null,
      body.snapshot?.counts?.faultySensors ?? null, body.snapshot?.counts?.controllers ?? null,
      JSON.stringify(body.snapshot || {}), body.snapshot?.device?.name || null
    ]
  );
  await pool.query(
    `INSERT INTO device_metrics (id,device_id,cpu_usage,ram_total,ram_used,ram_free,cpu_temperature,disk_total,disk_used,disk_free,disk_usage)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [uuid(), device.id, metrics.cpuUsage ?? null, metrics.ramTotal ?? null, metrics.ramUsed ?? null,
     metrics.ramFree ?? null, metrics.cpuTemperature ?? null, metrics.diskTotal ?? null,
     metrics.diskUsed ?? null, metrics.diskFree ?? null, metrics.diskUsage ?? null]
  );
  res.json({ ok: true, confirmed: true });
});

async function insertBatch(req, res, table, uidColumn, sequenceColumn, fields, valuesBuilder) {
  const device = await findDeviceByToken(req, res);
  if (!device) return;
  const rows = Array.isArray(req.body?.rows) ? req.body.rows.slice(0, 500) : [];
  const client = await pool.connect();
  let confirmed = 0;
  try {
    await client.query("BEGIN");
    for (const row of rows) {
      const uid = String(row.id || row.uid || "").slice(0, 128);
      const sequence = Number(row.sequence);
      if (!uid || !Number.isSafeInteger(sequence) || sequence < 0) continue;
      const values = valuesBuilder(device.id, row, uid, sequence);
      await client.query(
        `INSERT INTO ${table} (${fields}) VALUES (${fields.split(",").map((_, i) => `$${i + 1}`).join(",")})
         ON CONFLICT (device_id, ${uidColumn}) DO NOTHING`,
        values
      );
      confirmed = Math.max(confirmed, sequence);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  res.json({ confirmedSequence: confirmed });
}

app.post("/api/agent/v1/events", async (req, res) => {
  await insertBatch(req, res, "device_events", "event_uid", "event_sequence",
    "id,device_id,event_uid,event_sequence,event_type,message,payload,event_time",
    (deviceId, row, uid, sequence) => [
      uuid(), deviceId, uid, sequence, String(row.eventType || row.type || "unknown").slice(0, 64),
      String(row.message || "").slice(0, 2000), JSON.stringify(row.payload || null),
      row.eventTime ? new Date(row.eventTime) : new Date()
    ]);
});

app.post("/api/agent/v1/errors", async (req, res) => {
  await insertBatch(req, res, "device_errors", "error_uid", "error_sequence",
    "id,device_id,error_uid,error_sequence,error_type,source,message,stack,payload,event_time",
    (deviceId, row, uid, sequence) => [
      uuid(), deviceId, uid, sequence, String(row.errorType || row.type || "unknown").slice(0, 64),
      String(row.source || "unknown").slice(0, 64), String(row.message || "").slice(0, 2000),
      row.stack ? String(row.stack).slice(0, 8000) : null, JSON.stringify(row.payload || null),
      row.eventTime ? new Date(row.eventTime) : new Date()
    ]);
});

app.get("/api/agent/v1/firmware/pending", async (req, res) => {
  const device = await findDeviceByToken(req, res);
  if (!device) return;
  const result = await pool.query(
    `SELECT id, file_name, file_size, sha256, created_at
     FROM firmware_updates
     WHERE device_id=$1 AND status='pending'
     ORDER BY created_at, id
     LIMIT 1`,
    [device.id]
  );
  const update = result.rows[0];
  res.json({
    update: update ? {
      id: update.id,
      fileName: update.file_name,
      size: Number(update.file_size),
      sha256: update.sha256,
      uploadedAt: update.created_at
    } : null
  });
});

app.get("/api/agent/v1/firmware/:id/download", async (req, res) => {
  const device = await findDeviceByToken(req, res);
  if (!device) return;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(req.params.id)) {
    return res.status(400).json({ message: "Некорректный идентификатор прошивки" });
  }
  const result = await pool.query(
    `SELECT file_name, file_size, sha256, content
     FROM firmware_updates
     WHERE id=$1 AND device_id=$2 AND status='pending'`,
    [req.params.id, device.id]
  );
  const update = result.rows[0];
  if (!update) return res.status(404).json({ message: "Ожидающая прошивка не найдена" });
  res.set({
    "Content-Type": "application/octet-stream",
    "Content-Length": update.file_size,
    "X-Firmware-Sha256": update.sha256,
    "Cache-Control": "no-store"
  });
  res.send(update.content);
});

app.post("/api/agent/v1/firmware/:id/received", async (req, res) => {
  const device = await findDeviceByToken(req, res);
  if (!device) return;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(req.params.id)) {
    return res.status(400).json({ message: "Некорректный идентификатор прошивки" });
  }
  const size = Number(req.body?.size);
  const sha256 = String(req.body?.sha256 || "").toLowerCase();
  if (!Number.isSafeInteger(size) || size <= 0 || !/^[a-f0-9]{64}$/.test(sha256)) {
    return res.status(400).json({ message: "Некорректное подтверждение получения прошивки" });
  }
  const result = await pool.query(
    `UPDATE firmware_updates
     SET status='received', received_at=COALESCE(received_at, NOW())
     WHERE id=$1 AND device_id=$2 AND file_size=$3 AND sha256=$4
       AND status IN ('pending','received')
     RETURNING id`,
    [req.params.id, device.id, size, sha256]
  );
  if (!result.rowCount) {
    return res.status(409).json({ message: "Прошивка не найдена или контрольная сумма не совпадает" });
  }
  res.json({ ok: true });
});

app.get("/api/agent/v1/config", async (req, res) => {
  const device = await findDeviceByToken(req, res);
  if (!device) return;
  res.json({ heartbeat: 30000, snapshot: 60000, systemMetrics: 60000, diskMetrics: 300000 });
});

app.post(
  "/api/devices/:id/firmware",
  auth,
  requireAdmin,
  parseFirmwareBody,
  async (req, res) => {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      return res.status(400).json({ message: "Выберите непустой файл прошивки" });
    }

    let fileName;
    try {
      fileName = decodeURIComponent(String(req.headers["x-firmware-filename"] || "")).trim();
    } catch {
      return res.status(400).json({ message: "Некорректное имя файла прошивки" });
    }
    if (!fileName || Buffer.byteLength(fileName, "utf8") > 255 ||
        /[\\/\u0000-\u001f\u007f]/.test(fileName)) {
      return res.status(400).json({ message: "Некорректное имя файла прошивки" });
    }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(req.params.id)) {
      return res.status(400).json({ message: "Некорректный идентификатор устройства" });
    }

    try {
      const deviceResult = await pool.query(
        `SELECT id FROM devices
         WHERE id=$1 AND status NOT IN ('pending','rejected')
           AND agent_token_hash IS NOT NULL AND agent_token_revoked_at IS NULL`,
        [req.params.id]
      );
      if (!deviceResult.rowCount) {
        return res.status(404).json({ message: "Устройство не найдено или Agent не активирован" });
      }

      const sha256 = crypto.createHash("sha256").update(req.body).digest("hex");
      const result = await pool.query(
        `INSERT INTO firmware_updates
           (id, device_id, file_name, file_size, sha256, content, uploaded_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         RETURNING id, file_name, file_size, sha256, status, created_at`,
        [uuid(), req.params.id, fileName, req.body.length, sha256, req.body, req.user.sub]
      );
      const update = result.rows[0];
      res.status(201).json({
        update: {
          id: update.id,
          fileName: update.file_name,
          size: Number(update.file_size),
          sha256: update.sha256,
          status: update.status,
          uploadedAt: update.created_at
        }
      });
    } catch (error) {
      console.error("[API] Firmware upload failed:", error.message);
      res.status(500).json({ message: "Не удалось сохранить прошивку в Cloud" });
    }
  }
);

app.post("/api/dashboard/login", async (req, res) => {
  const login = String(req.body?.login || "").slice(0, 128);
  const password = String(req.body?.password || "").slice(0, 256);
  const result = await pool.query("SELECT * FROM app_users WHERE login=$1", [login]);
  const user = result.rows[0];
  if (!user || !await bcrypt.compare(password, user.password_hash)) return res.status(401).json({ message: "Неверные учётные данные" });
  const token = jwt.sign({ sub: user.id, role: user.role }, process.env.JWT_SECRET, { expiresIn: "8h" });
  res.json({ token });
});

app.get("/api/dashboard", auth, async (_req, res) => {
  const threshold = Number(process.env.OFFLINE_THRESHOLD_MINUTES || 5);
  const result = await pool.query(
    `SELECT COUNT(*) FILTER (WHERE status <> 'rejected')::int AS total,
      COUNT(*) FILTER (WHERE status NOT IN ('pending','rejected') AND last_seen >= NOW() - ($1 * INTERVAL '1 minute'))::int AS online,
      COUNT(*) FILTER (WHERE status NOT IN ('pending','rejected') AND (last_seen IS NULL OR last_seen < NOW() - ($1 * INTERVAL '1 minute')))::int AS offline,
      COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
      COUNT(*) FILTER (WHERE faulty_sensor_count > 0)::int AS warning,
      COALESCE(SUM(faulty_sensor_count),0)::int AS faults,
      COALESCE(SUM(sensor_count),0)::int AS sensors
     FROM devices`, [threshold]
  );
  res.json(result.rows[0]);
});

app.get("/api/devices", auth, async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  const threshold = Number(process.env.OFFLINE_THRESHOLD_MINUTES || 5);
  try {
    const result = await pool.query(
    `SELECT d.id, d.device_code, d.name, d.status AS enrollment_status,
       current_status.status, current_status.status AS live_status, d.last_seen,
       d.sensor_count, d.faulty_sensor_count, d.cpu_usage, d.ram_used
     FROM devices d
     CROSS JOIN LATERAL (
       SELECT ${deviceLiveStatusSql("d.status", "d.last_seen", "$3")} AS status
     ) current_status
     ORDER BY (d.status='pending') DESC, (d.status='rejected') ASC, d.last_seen DESC NULLS LAST
     LIMIT $1 OFFSET $2`,
      [limit, offset, threshold]
    );
    res.json({ rows: result.rows, limit, offset });
  } catch (error) {
    console.error("[API] GET /api/devices failed:", error.message);
    res.status(500).json({ message: "Не удалось загрузить список устройств" });
  }
});

app.get("/api/devices/:id", auth, async (req, res) => {
  const threshold = Number(process.env.OFFLINE_THRESHOLD_MINUTES || 5);
  const result = await pool.query(
    `SELECT d.id, d.device_code, d.name, d.site, d.status AS enrollment_status,
       current_status.status, current_status.status AS live_status, d.last_seen,
       d.asps_version, d.agent_version, d.cpu_usage, d.ram_total, d.ram_used, d.ram_free,
       d.cpu_temperature, d.disk_total, d.disk_used, d.disk_free, d.disk_usage,
       d.uptime_seconds, d.sensor_count, d.active_sensor_count, d.faulty_sensor_count,
       d.controller_count, d.snapshot, d.agent_token_revoked_at, d.created_at, d.updated_at
     FROM devices d
     CROSS JOIN LATERAL (
       SELECT ${deviceLiveStatusSql("d.status", "d.last_seen", "$2")} AS status
     ) current_status
     WHERE d.id=$1`,
    [req.params.id, threshold]
  );
  if (!result.rows[0]) return res.status(404).json({ message: "Устройство не найдено" });
  res.json(result.rows[0]);
});

app.post("/api/devices/:id/enrollment/approve", auth, async (req, res) => {
  if (req.user.role !== "admin") {
    return res.status(403).json({ message: "Только администратор может подтверждать устройства" });
  }
  const result = await pool.query(
    `UPDATE devices
     SET status='approved', agent_token_hash=NULL, agent_token_revoked_at=NULL, updated_at=NOW()
     WHERE id=$1 AND status='pending' AND enrollment_token_hash IS NOT NULL
     RETURNING id`,
    [req.params.id]
  );
  if (!result.rowCount) {
    return res.status(409).json({ message: "Запрос регистрации не найден или уже обработан" });
  }
  res.json({ ok: true });
});

app.post("/api/devices/:id/enrollment/reject", auth, async (req, res) => {
  if (req.user.role !== "admin") {
    return res.status(403).json({ message: "Только администратор может отклонять устройства" });
  }
  const result = await pool.query(
    `UPDATE devices
     SET status='rejected', agent_token_hash=NULL, agent_token_revoked_at=NOW(), updated_at=NOW()
     WHERE id=$1 AND status='pending' RETURNING id`,
    [req.params.id]
  );
  if (!result.rowCount) {
    return res.status(409).json({ message: "Запрос регистрации не найден или уже обработан" });
  }
  res.json({ ok: true });
});

app.get("/api/devices/:id/metrics", auth, async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 1000);
  const result = await pool.query(
    "SELECT * FROM device_metrics WHERE device_id=$1 ORDER BY created_at DESC LIMIT $2",
    [req.params.id, limit]
  );
  res.json({ rows: result.rows });
});

app.get("/api/devices/:id/events", auth, async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 500);
  const { afterSequence, beforeSequence } = req.query;
  const orderBySequence = req.query.order === "sequence";
  if ((afterSequence !== undefined && beforeSequence !== undefined) ||
      [afterSequence, beforeSequence].some((sequence) => sequence !== undefined && !/^\d+$/.test(String(sequence)))) {
    return res.status(400).json({ message: "Некорректный курсор журнала" });
  }
  const cursor = afterSequence ?? beforeSequence;
  if (cursor !== undefined) {
    const comparison = afterSequence !== undefined ? ">" : "<";
    const direction = afterSequence !== undefined ? "ASC" : "DESC";
    const result = await pool.query(
      `SELECT * FROM device_events
       WHERE device_id=$1 AND event_sequence ${comparison} $2::bigint
       ORDER BY event_sequence ${direction}
       LIMIT $3`,
      [req.params.id, String(cursor), limit]
    );
    return res.json({ rows: result.rows });
  }
  const result = await pool.query(
    `SELECT * FROM device_events WHERE device_id=$1
     ORDER BY ${orderBySequence ? "event_sequence DESC" : "event_time DESC"} LIMIT $2`,
    [req.params.id, limit]
  );
  res.json({ rows: result.rows });
});

app.get("/api/devices/:id/errors", auth, async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 500);
  const { afterSequence, beforeSequence } = req.query;
  const orderBySequence = req.query.order === "sequence";
  if ((afterSequence !== undefined && beforeSequence !== undefined) ||
      [afterSequence, beforeSequence].some((sequence) => sequence !== undefined && !/^\d+$/.test(String(sequence)))) {
    return res.status(400).json({ message: "Некорректный курсор журнала" });
  }
  const cursor = afterSequence ?? beforeSequence;
  if (cursor !== undefined) {
    const comparison = afterSequence !== undefined ? ">" : "<";
    const direction = afterSequence !== undefined ? "ASC" : "DESC";
    const result = await pool.query(
      `SELECT * FROM device_errors
       WHERE device_id=$1 AND error_sequence ${comparison} $2::bigint
       ORDER BY error_sequence ${direction}
       LIMIT $3`,
      [req.params.id, String(cursor), limit]
    );
    return res.json({ rows: result.rows });
  }
  const result = await pool.query(
    `SELECT * FROM device_errors WHERE device_id=$1
     ORDER BY ${orderBySequence ? "error_sequence DESC" : "event_time DESC"} LIMIT $2`,
    [req.params.id, limit]
  );
  res.json({ rows: result.rows });
});

app.get("/api/events", auth, async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 500);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  const result = await pool.query(
    "SELECT e.*, d.device_code, d.name FROM device_events e JOIN devices d ON d.id=e.device_id ORDER BY e.event_time DESC LIMIT $1 OFFSET $2",
    [limit, offset]
  );
  res.json({ rows: result.rows, limit, offset });
});

app.get("/api/errors", auth, async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 500);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  const result = await pool.query(
    "SELECT e.*, d.device_code, d.name FROM device_errors e JOIN devices d ON d.id=e.device_id ORDER BY e.event_time DESC LIMIT $1 OFFSET $2",
    [limit, offset]
  );
  res.json({ rows: result.rows, limit, offset });
});

async function start() {
  await pool.query("SELECT 1");
  await pool.query("SELECT 1 FROM devices LIMIT 0");
  app.listen(port, "0.0.0.0", () => console.log(`ASPS Cloud API listening on ${port}`));
}

start().catch(async (error) => {
  console.error("ASPS Cloud API failed to start:", error.code === "3D000"
    ? "database does not exist; create it and run `npm run migrate`"
    : error.message);
  await pool.end();
  process.exit(1);
});
