# ASPS Cloud MVP

## Локальный Backend

В существующий Backend добавлен маршрут `/internal/monitoring`, доступный только с loopback. Миграция создаёт таблицы `monitoring_events` и `monitoring_errors` добавочно и не удаляет существующие данные.

```bash
cd backend
npm run migrate
npm start
```

## Agent и готовый образ Raspberry Pi

В образе укажите только адреса Cloud API и локального Backend. `deviceId` и токен заранее не нужны: Agent определит MAC, запросит регистрацию и будет ждать подтверждения администратора в Cloud.

```bash
sudo useradd --system --home-dir /var/lib/asps-monitoring-agent --create-home --shell /usr/sbin/nologin asps
sudo install -d -m 750 -o root -g asps /opt/asps-monitoring-agent /opt/asps-monitoring-agent/src
sudo install -d -m 750 -o asps -g asps /var/lib/asps-monitoring-agent
sudo install -d -m 750 -o root -g asps /etc/asps-monitoring-agent
sudo install -m 755 raspberry-agent/src/index.js /opt/asps-monitoring-agent/src/index.js
sudo install -m 640 -o root -g asps raspberry-agent/config.example.json /etc/asps-monitoring-agent/config.json
# Отредактируйте serverUrl и localApiUrl в /etc/asps-monitoring-agent/config.json
sudo cp raspberry-agent/systemd/asps-monitoring-agent.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now asps-monitoring-agent
```

При первом запуске Agent предпочитает MAC Wi-Fi, затем Ethernet; создаёт имя `ASPS-` + последние четыре символа MAC в верхнем регистре (например, `ASPS-34D1`). Полный MAC в нормализованном виде используется как уникальный код устройства. Имя и токен сохраняются локально, токен — в `/var/lib/asps-monitoring-agent/credentials.json` с правами `0600`. Курсоры и очередь также сохраняются в этой папке.

После запуска откройте Cloud Dashboard и проверьте ожидающее устройство по его MAC/имени, затем нажмите «Одобрить». Agent сам получит токен и сохранит его; никакого общего enrollment-секрета в образе нет. MAC сам по себе не является доказательством личности, поэтому подтверждайте только свои устройства.

## Доставка файла прошивки на Raspberry Pi

После миграции Cloud авторизованный администратор может открыть устройство в Dashboard и загрузить файл в блоке «Прошивка Raspberry Pi». Размер файла — до 128 МБ. Cloud сохраняет файл в PostgreSQL, а Agent забирает его при следующем подключении, проверяет SHA-256 и сохраняет в `$ASPS_AGENT_STATE/firmware/` (по умолчанию `/var/lib/asps-monitoring-agent/firmware/`). После сохранения на Raspberry Agent подтверждает получение, а в журнале устройства появляется событие «Появилась новая прошивка: …». Файл автоматически удаляется с Raspberry через пять минут после сохранения. Прошивка STM через Raspberry на этом этапе не выполняется.

Чтобы включить эту возможность, обновите Cloud Server, Dashboard, локальный Backend и Raspberry Agent. Примените обе миграции:

```bash
# Cloud database
(cd asps-cloud/server && npm run migrate)

# Local Backend database on the Raspberry Pi
(cd backend && npm run migrate)
```

Для доставки событий Agent должен иметь доступ к локальному Monitoring API Backend (`localApiUrl`). Если Cloud или локальный Backend временно недоступен, незавершённое подтверждение/событие сохраняется в очереди Agent и повторяется позже. Загружать файлы могут только пользователи Cloud с ролью администратора.

## Cloud

```bash
cd asps-cloud/server
npm install
cp .env.example .env
# При необходимости отредактируйте DATABASE_URL и задайте секреты в .env
createdb asps_cloud
npm run migrate
npm run create-admin
npm start
```

`create-admin` создаёт администратора `admin` и выдаёт случайный пароль один раз. Сохраните его. Вход в Dashboard выполняется по этому логину и паролю; отдельный JWT вручную получать не нужно. Если база уже создана, пропустите `createdb asps_cloud`.

Для Docker вместо локального запуска настройте переменные в `deploy/.env` и выполните `docker compose -f deploy/docker-compose.yml up -d --build`. PostgreSQL не публикуется наружу. Добавьте реальные TLS-сертификаты в Nginx перед production-развёртыванием.

## Локальный smoke-тест Agent на Mac

Для smoke-теста нужны ASPS Backend на `3000`, Cloud API на `8080` и Agent. Создайте отдельный конфиг без `deviceId` и токена:

```json
{
  "serverUrl": "http://127.0.0.1:8080",
  "localApiUrl": "http://127.0.0.1:3000/internal/monitoring",
  "intervals": {
    "heartbeat": 5000,
    "snapshot": 5000,
    "systemMetrics": 5000,
    "diskMetrics": 30000
  }
}
```

Запустите Agent с отдельной папкой состояния:

```bash
cd asps-cloud/raspberry-agent
ASPS_AGENT_CONFIG="$PWD/local-auto-config.json" \
ASPS_AGENT_STATE="$PWD/.local-auto-state" \
node src/index.js
```

Одобрите появившееся устройство в Dashboard. Затем Agent получит токен и начнёт отправлять отчёты. На Mac имя также вычисляется по выбранному сетевому MAC; температура CPU будет `null`.

Проверить список Cloud устройств можно так:

```bash
psql -d asps_cloud -c "SELECT device_code, name, status, last_seen FROM devices ORDER BY created_at DESC LIMIT 10"
```

Остановить тестовый Agent можно `Ctrl+C`. Локальные конфиги и состояние не коммитьте.

## Удалённый доступ из Tauri

В Settings раздел «Удалённый доступ» показывает имя мониторинга (по умолчанию hostname) и позволяет задать имя, которое Agent передаст Cloud при следующем отчёте. Настройки интернета применяются только из Linux Tauri-приложения с NetworkManager (`nmcli`): Ethernet выбирается лишь если кабель уже подключён, Wi-Fi подключается по SSID и паролю после отдельного подтверждения. Смена сети может оборвать удалённый доступ.

Пароль Wi-Fi не записывается в ASPS DB, конфиг Agent или Cloud. Он кратковременно передаётся NetworkManager через временный файл с правами `0600`; сохранённый системный профиль и его пароль управляются NetworkManager. Для применения действий NetworkManager нужны соответствующие права/polkit. На macOS и в обычном браузере этот раздел показывает состояние/имя, но не меняет сетевую конфигурацию ОС.
