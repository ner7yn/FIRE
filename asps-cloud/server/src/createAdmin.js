require("dotenv").config();
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const { Pool } = require("pg");
const { v4: uuid } = require("uuid");

async function createAdmin() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL не задан. Создайте server/.env на основе server/.env.example.");
  }

  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const login = process.argv[2] || "admin";
    const existing = await pool.query("SELECT id FROM app_users WHERE login=$1", [login]);
    if (existing.rowCount) {
      throw new Error(`Пользователь «${login}» уже существует; пароль не изменён.`);
    }

    const password = crypto.randomBytes(18).toString("base64url");
    const passwordHash = await bcrypt.hash(password, 12);
    await pool.query(
      "INSERT INTO app_users (id, login, password_hash, role) VALUES ($1, $2, $3, 'admin')",
      [uuid(), login, passwordHash]
    );
    console.log(`Создан администратор.\nЛогин: ${login}\nПароль (сохраните сейчас): ${password}`);
  } finally {
    await pool.end();
  }
}

createAdmin().catch((error) => {
  console.error("Не удалось создать администратора:", error.code === "3D000"
    ? "база данных не существует; создайте её и выполните npm run migrate"
    : error.message);
  process.exit(1);
});
