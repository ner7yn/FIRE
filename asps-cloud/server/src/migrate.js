require("dotenv").config();
const fs = require("fs");
const path = require("path");
const { Pool } = require("pg");

async function migrate() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL не задан. Создайте server/.env на основе server/.env.example.");
  }
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const dir = process.env.MIGRATIONS_DIR || path.resolve(__dirname, "../../database/migrations");
  const files = fs.readdirSync(dir).filter((name) => name.endsWith(".sql")).sort();
  const client = await pool.connect();
  try {
    for (const file of files) {
      await client.query("BEGIN");
      await client.query(fs.readFileSync(path.join(dir, file), "utf8"));
      await client.query("COMMIT");
    }
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

migrate().then(() => console.log("Cloud migrations completed")).catch((error) => {
  const cause = error.code === "3D000"
    ? "База данных не существует. Создайте её командой `createdb asps_cloud`."
    : error.message;
  console.error("Cloud migration failed:", cause);
  process.exit(1);
});
