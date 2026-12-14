// ═══════════════════════════════════════════════════════════
// database.js — SQLite через better-sqlite3
//
// Преимущества перед sql.js:
//   • Нет ограничения на размер базы (sql.js грузил всё в RAM)
//   • Запись в файл напрямую, без export() на каждый INSERT
//   • В 10–100 раз быстрее на больших объёмах
//   • Поддерживает WAL-режим (Write-Ahead Logging)
//
// Установка: npm install better-sqlite3
// (один раз, в папке с server.js)
// ═══════════════════════════════════════════════════════════

let Database;
try {
  Database = require('better-sqlite3');
} catch (e) {
  console.error('\n❌ Не установлен better-sqlite3!');
  console.error('   Выполните: npm install better-sqlite3');
  console.error('   Затем перезапустите сервер.\n');
  process.exit(1);
}

const path = require('path');
const fs   = require('fs');

// PGK_DB — другой файл базы (используют автотесты, чтобы не трогать рабочую)
const DB_PATH = process.env.PGK_DB || path.join(__dirname, 'survey.db');
let _db = null;

// Восстановление из резервной копии подкладывается файлом «<база>.restore» и
// подменяет базу ЗДЕСЬ, до открытия: перезаписывать открытый файл нельзя — испортится.
function applyPendingRestore() {
  const pend = DB_PATH + '.restore';
  if (!fs.existsSync(pend)) return;
  try {
    for (const s of ['-wal', '-shm', '-journal']) { try { fs.unlinkSync(DB_PATH + s); } catch (e) {} }
    fs.renameSync(pend, DB_PATH);
    console.log('  ♻️  База восстановлена из резервной копии');
  } catch (e) { console.error('  ⚠️  Не удалось применить восстановление:', e.message); }
}

async function getDb() {
  if (_db) return _db;

  applyPendingRestore();
  _db = new Database(DB_PATH);

  // Ждать до 15 с при блокировке файла (другой процесс/антивирус/синхронизация),
  // а не падать сразу с ошибкой.
  _db.pragma('busy_timeout = 15000');
  _db.pragma('foreign_keys = ON');

  // ── Режим журнала ─────────────────────────────────────────────────────────
  // WAL быстрее, НО требует общий shared-memory файл (survey.db-shm) и НЕ работает
  // на сетевых дисках / UNC-путях / в синхронизируемых папках (OneDrive и т.п.) —
  // там SQLite выдаёт «disk I/O error». Поэтому по умолчанию используем DELETE —
  // надёжный режим, работающий ВЕЗДЕ. WAL можно включить переменной окружения
  // SPUTNIK_WAL=1 (только если база на локальном SSD).
  const isUNC = /^\\\\/.test(DB_PATH);               // путь вида \\сервер\папка
  let mode = 'delete';
  if (process.env.SPUTNIK_WAL === '1' && !isUNC) {
    try { mode = String(_db.pragma('journal_mode = WAL', { simple: true }) || '').toLowerCase(); }
    catch (e) { mode = 'delete'; }
  }
  if (mode !== 'wal') {
    try { _db.pragma('journal_mode = DELETE'); } catch (e) {}
    mode = 'delete';
  }
  // В режиме DELETE «NORMAL» при отключении питания может потерять последние записи —
  // для журнала DELETE берём FULL (WAL с NORMAL и так безопасен)
  _db.pragma(mode === 'wal' ? 'synchronous = NORMAL' : 'synchronous = FULL');
  // кэш страниц базы в памяти 32 МБ (по умолчанию ~2 МБ) и временные таблицы в памяти —
  // меньше чтений с диска на частых запросах (слои, объёмы, дашборд)
  try { _db.pragma('cache_size = -32000'); _db.pragma('temp_store = MEMORY'); } catch (e) {}
  console.log(`[DB] journal_mode = ${mode.toUpperCase()}${isUNC ? ' (сетевой путь UNC)' : ''}`);

  _db.exec(`
    CREATE TABLE IF NOT EXISTS bases (
      id TEXT PRIMARY KEY, name TEXT NOT NULL,
      lat REAL NOT NULL, lng REAL NOT NULL,
      description TEXT, created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS pgk_workers (
      id TEXT PRIMARY KEY, name TEXT NOT NULL,
      role TEXT, phone TEXT, base_id TEXT, machine_id TEXT,
      notes TEXT, created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS pgk_machinery (
      id TEXT PRIMARY KEY, name TEXT NOT NULL,
      type TEXT, plate_number TEXT, base_id TEXT,
      status TEXT DEFAULT 'working', lat REAL, lng REAL,
      notes TEXT, created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS pgk_equipment (
      id TEXT PRIMARY KEY, name TEXT NOT NULL,
      type TEXT, serial_number TEXT, base_id TEXT,
      status TEXT DEFAULT 'working',
      notes TEXT, created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS materials (
      id TEXT PRIMARY KEY, base_id TEXT NOT NULL,
      name TEXT NOT NULL, amount REAL DEFAULT 0,
      unit TEXT DEFAULT 'шт', min_amount REAL DEFAULT 0, notes TEXT
    );
    CREATE TABLE IF NOT EXISTS sites (
      id TEXT PRIMARY KEY, name TEXT NOT NULL,
      client TEXT, contract_number TEXT,
      start_date TEXT, end_date TEXT, estimated_end TEXT,
      status TEXT DEFAULT 'active', completion_percent INTEGER DEFAULT 0,
      notes TEXT, address TEXT, created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS site_bases (
      site_id TEXT NOT NULL, base_id TEXT NOT NULL,
      PRIMARY KEY(site_id, base_id)
    );
    CREATE TABLE IF NOT EXISTS progress_items (
      id TEXT PRIMARY KEY, site_id TEXT NOT NULL,
      work_type TEXT NOT NULL, completed REAL DEFAULT 0,
      total REAL DEFAULT 0, unit TEXT DEFAULT 'шт', notes TEXT
    );
    CREATE TABLE IF NOT EXISTS volumes (
      id TEXT PRIMARY KEY, site_id TEXT NOT NULL,
      category TEXT NOT NULL, name TEXT NOT NULL,
      amount REAL DEFAULT 0, unit TEXT DEFAULT 'шт',
      geojson TEXT, color TEXT DEFAULT '#1a56db', notes TEXT
    );
    CREATE TABLE IF NOT EXISTS kml_layers (
      id TEXT PRIMARY KEY, name TEXT NOT NULL,
      geojson TEXT NOT NULL, color TEXT DEFAULT '#1a56db',
      visible INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS kameral_reports (
      id TEXT PRIMARY KEY, site_id TEXT NOT NULL,
      specialist_name TEXT, specialist_role TEXT,
      completion_percent INTEGER DEFAULT 0,
      revision TEXT DEFAULT 'Р0',
      report_link TEXT, notes TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS kameral_remarks (
      id TEXT PRIMARY KEY, report_id TEXT NOT NULL,
      text TEXT NOT NULL, link TEXT,
      status TEXT DEFAULT 'open',
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS activity_log (
      id TEXT PRIMARY KEY, site_id TEXT, base_id TEXT,
      action TEXT NOT NULL, details TEXT,
      user_name TEXT DEFAULT 'Система',
      created_at TEXT DEFAULT (datetime('now'))
    );
  `);

  // «уже есть такой столбец/индекс» — норма при каждом запуске; прочие ошибки — в журнал
  const ta = (sql) => { try { _db.exec(sql); } catch (e) { if (!/duplicate column|already exists/i.test(e.message)) console.warn('[DB] миграция:', sql.slice(0, 80), '—', e.message); } };

  ta('ALTER TABLE sites ADD COLUMN crs_json TEXT');
  ta('ALTER TABLE sites ADD COLUMN sts_m REAL');   // мощность сезонно-талого слоя, м: талые грунты не глубже — не «талая скважина»   // система координат объекта (состояние выбора crs-picker), общая для всех
  ta('ALTER TABLE pgk_workers ADD COLUMN machine_id TEXT');
  ta('ALTER TABLE pgk_workers ADD COLUMN base_id TEXT');
  ta('ALTER TABLE pgk_machinery ADD COLUMN base_id TEXT');
  ta('ALTER TABLE pgk_machinery ADD COLUMN lat REAL');
  ta('ALTER TABLE pgk_machinery ADD COLUMN lng REAL');
  ta('ALTER TABLE kml_layers ADD COLUMN visible INTEGER DEFAULT 1');
  ta('ALTER TABLE pgk_workers ADD COLUMN start_date TEXT');
  ta("CREATE TABLE IF NOT EXISTS vol_progress (id TEXT PRIMARY KEY, volume_id TEXT NOT NULL, site_id TEXT NOT NULL, work_date TEXT NOT NULL, completed REAL DEFAULT 0, notes TEXT DEFAULT '', geojson TEXT, created_at TEXT DEFAULT (datetime('now')))");
  ta("CREATE TABLE IF NOT EXISTS site_tasks (id TEXT PRIMARY KEY, site_id TEXT NOT NULL, title TEXT NOT NULL, description TEXT DEFAULT '', responsible TEXT DEFAULT '', due_date TEXT, priority TEXT DEFAULT 'normal', status TEXT DEFAULT 'open', created_at TEXT DEFAULT (datetime('now')))");
  ta("ALTER TABLE volumes ADD COLUMN plan_start TEXT");
  ta("ALTER TABLE volumes ADD COLUMN plan_end TEXT");
  ta("ALTER TABLE volumes ADD COLUMN fill_opacity REAL DEFAULT 0.25");
  ta("ALTER TABLE progress_items ADD COLUMN volume_id TEXT");
  ta("ALTER TABLE progress_items ADD COLUMN work_date TEXT");
  ta("ALTER TABLE vol_progress ADD COLUMN geojson TEXT");
  ta("ALTER TABLE vol_progress ADD COLUMN worker_ids TEXT DEFAULT ''");
  ta("ALTER TABLE vol_progress ADD COLUMN drill_ids TEXT DEFAULT ''");
  ta("ALTER TABLE vol_progress ADD COLUMN act_date TEXT");
  ta("ALTER TABLE vol_progress ADD COLUMN machine_id TEXT");
  ta("ALTER TABLE vol_progress ADD COLUMN act_number TEXT DEFAULT ''");
  ta("ALTER TABLE vol_progress ADD COLUMN cell_color TEXT DEFAULT ''");
  ta("ALTER TABLE vol_progress ADD COLUMN row_type TEXT DEFAULT 'fact'");
  ta("ALTER TABLE vol_progress ADD COLUMN hidden INTEGER DEFAULT 0");
  ta("ALTER TABLE site_tasks ADD COLUMN closed_by TEXT");
  ta("ALTER TABLE site_tasks ADD COLUMN closed_at TEXT");
  ta("ALTER TABLE kml_layers ADD COLUMN site_id TEXT");
  ta("ALTER TABLE pgk_workers ADD COLUMN status TEXT DEFAULT 'home'");
  ta("ALTER TABLE pgk_machinery ADD COLUMN vehicle_type TEXT");
  ta("ALTER TABLE pgk_machinery ADD COLUMN drill_id TEXT");
  ta("CREATE TABLE IF NOT EXISTS worker_shifts (id TEXT PRIMARY KEY, worker_id TEXT NOT NULL, base_id TEXT, start_date TEXT, end_date TEXT, days INTEGER DEFAULT 0, notes TEXT, created_at TEXT DEFAULT (datetime('now')))");
  ta("CREATE TABLE IF NOT EXISTS photos (id TEXT PRIMARY KEY, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, filename TEXT NOT NULL, caption TEXT DEFAULT '', created_at TEXT DEFAULT (datetime('now')))");
  ta("ALTER TABLE photos ADD COLUMN entity_type TEXT");
  ta("ALTER TABLE photos ADD COLUMN entity_id TEXT");
  ta("ALTER TABLE photos ADD COLUMN filename TEXT");
  ta("CREATE TABLE IF NOT EXISTS backups (id TEXT PRIMARY KEY, filename TEXT NOT NULL, size INTEGER, created_at TEXT DEFAULT (datetime('now')))");
  ta("CREATE TABLE IF NOT EXISTS machine_moves (id TEXT PRIMARY KEY, machine_id TEXT NOT NULL, base_id TEXT, lat REAL, lng REAL, notes TEXT DEFAULT '', created_at TEXT DEFAULT (datetime('now')))");
  ta("ALTER TABLE pgk_equipment ADD COLUMN responsible TEXT DEFAULT ''");
  ta("CREATE TABLE IF NOT EXISTS materials_log (id TEXT PRIMARY KEY, material_id TEXT NOT NULL, base_id TEXT NOT NULL, prev_amount REAL DEFAULT 0, new_amount REAL DEFAULT 0, change_amount REAL DEFAULT 0, act_date TEXT, notes TEXT DEFAULT '', user_name TEXT DEFAULT '', created_at TEXT DEFAULT (datetime('now')))");
  ta("ALTER TABLE materials ADD COLUMN initial_amount REAL DEFAULT 0");
  ta("ALTER TABLE materials ADD COLUMN last_act_date TEXT");
  ta("ALTER TABLE materials ADD COLUMN category TEXT DEFAULT ''");
  ta("ALTER TABLE materials ADD COLUMN weight REAL DEFAULT 0");
  ta(`CREATE TABLE IF NOT EXISTS global_tasks (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT DEFAULT '',
    priority TEXT DEFAULT 'normal', category TEXT DEFAULT 'general',
    due_date TEXT, site_id TEXT, base_id TEXT, created_by TEXT DEFAULT '',
    status TEXT DEFAULT 'open', responsibles TEXT DEFAULT '[]',
    confirmations TEXT DEFAULT '[]', created_at TEXT DEFAULT (datetime('now')),
    closed_at TEXT, notes TEXT DEFAULT ''
  )`);
  ta(`CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY, recipient TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'task_assigned',
    title TEXT NOT NULL, body TEXT DEFAULT '',
    ref_id TEXT, ref_type TEXT DEFAULT 'gtask',
    is_read INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now'))
  )`);
  ta(`CREATE TABLE IF NOT EXISTS cargo_orders (
    id TEXT PRIMARY KEY, num TEXT NOT NULL, base_id TEXT,
    from_desc TEXT DEFAULT '', depart_date TEXT, eta_date TEXT,
    actual_arrive TEXT, status TEXT DEFAULT 'new',
    driver TEXT DEFAULT '', vehicle TEXT DEFAULT '',
    items TEXT DEFAULT '[]', total_weight REAL DEFAULT 0,
    notes TEXT DEFAULT '', created_by TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now'))
  )`);
  ta("ALTER TABLE kml_layers ADD COLUMN symbol TEXT DEFAULT 'point'");
  ta("ALTER TABLE kml_layers ADD COLUMN group_id TEXT DEFAULT ''");
  ta("ALTER TABLE kml_layers ADD COLUMN line_dash TEXT DEFAULT 'solid'");
  ta("ALTER TABLE kml_layers ADD COLUMN min_zoom INTEGER DEFAULT 0");
  ta("ALTER TABLE kml_layers ADD COLUMN max_zoom INTEGER DEFAULT 20");
  ta("ALTER TABLE kml_layers ADD COLUMN size REAL DEFAULT 1");
  ta("CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
  ta("ALTER TABLE pgk_machinery ADD COLUMN driver_id TEXT");
  ta(`CREATE TABLE IF NOT EXISTS fuel_reserves (id TEXT PRIMARY KEY, base_id TEXT NOT NULL, fuel_type TEXT NOT NULL DEFAULT 'Дизельное топливо', amount REAL DEFAULT 0, notes TEXT DEFAULT '', updated_at TEXT DEFAULT (datetime('now')))`);
  ta(`CREATE TABLE IF NOT EXISTS spare_parts_groups (id TEXT PRIMARY KEY, name TEXT NOT NULL, sort_order INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now')))`);
  ta(`CREATE TABLE IF NOT EXISTS spare_parts (id TEXT PRIMARY KEY, group_id TEXT, name TEXT NOT NULL, quantity REAL DEFAULT 0, unit TEXT DEFAULT 'шт', location TEXT DEFAULT '', notes TEXT DEFAULT '', created_at TEXT DEFAULT (datetime('now')))`);
  ta(`CREATE TABLE IF NOT EXISTS fuel_transactions (id TEXT PRIMARY KEY, base_id TEXT NOT NULL, fuel_type TEXT NOT NULL, delta REAL NOT NULL, notes TEXT DEFAULT '', op_date TEXT, created_at TEXT DEFAULT (datetime('now')))`);
  ta(`CREATE TABLE IF NOT EXISTS equipment_groups (id TEXT PRIMARY KEY, name TEXT NOT NULL, sort_order INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now')))`);
  ta(`CREATE TABLE IF NOT EXISTS materials_groups (id TEXT PRIMARY KEY, name TEXT NOT NULL, sort_order INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now')))`);
  ta(`CREATE TABLE IF NOT EXISTS equipment_responsible_history (id TEXT PRIMARY KEY, equipment_id TEXT NOT NULL, responsible TEXT NOT NULL, assigned_at TEXT DEFAULT (datetime('now')), notes TEXT DEFAULT '')`);
  ta("ALTER TABLE pgk_equipment ADD COLUMN group_id TEXT DEFAULT ''");
  ta("ALTER TABLE pgk_equipment ADD COLUMN site_id TEXT DEFAULT ''");  // объект, на котором оборудование
  ta("ALTER TABLE pgk_equipment ADD COLUMN calib_date TEXT DEFAULT ''");
  // Груз: кому сообщить и кто подтвердил (раньше добавлялось внутри маршрута через
  // несуществующий d.run() — столбцы не появлялись, и новые заявки не создавались)
  ta("ALTER TABLE cargo_orders ADD COLUMN notify_workers TEXT DEFAULT '[]'");
  ta("ALTER TABLE cargo_orders ADD COLUMN cargo_confirmations TEXT DEFAULT '[]'"); // дата следующей поверки/калибровки (YYYY-MM-DD)
  // Журнал изменений оборудования: кто/где/статус — для истории перемещений в карточке
  ta(`CREATE TABLE IF NOT EXISTS equipment_history (id TEXT PRIMARY KEY, equipment_id TEXT NOT NULL, field TEXT NOT NULL, old_value TEXT DEFAULT '', new_value TEXT DEFAULT '', user_name TEXT DEFAULT '', at TEXT DEFAULT (datetime('now','localtime')))`);
  ta("CREATE INDEX IF NOT EXISTS idx_equipment_history ON equipment_history(equipment_id)");
  // Очередь выгрузок рельефа (routes/dem-jobs.js): файлы — в папке exports рядом с базой
  ta(`CREATE TABLE IF NOT EXISTS dem_jobs (id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT DEFAULT '', params_json TEXT,
      status TEXT DEFAULT 'queued', pct INTEGER DEFAULT 0, text TEXT DEFAULT '', file_name TEXT, file_size INTEGER, note TEXT DEFAULT '',
      error TEXT, user_name TEXT DEFAULT '', created_at TEXT DEFAULT (datetime('now','localtime')), started_at TEXT, finished_at TEXT)`);
  ta("ALTER TABLE kml_layers ADD COLUMN show_labels INTEGER DEFAULT 0");
  ta("ALTER TABLE kml_layers ADD COLUMN style_json TEXT");
  ta("ALTER TABLE kml_layers ADD COLUMN sort_order INTEGER");
  // версия геометрии слоя: растёт сама при каждом изменении geojson — браузеры
  // докачивают только изменившиеся слои (GET /api/layers?lite=1 + POST /api/layers-get)
  ta("ALTER TABLE kml_layers ADD COLUMN rev INTEGER DEFAULT 0");
  ta(`CREATE TRIGGER IF NOT EXISTS kml_layers_rev AFTER UPDATE OF geojson ON kml_layers
      WHEN NEW.geojson IS NOT OLD.geojson BEGIN UPDATE kml_layers SET rev = COALESCE(OLD.rev, 0) + 1 WHERE id = NEW.id; END`);   // порядок слоёв (перетаскивание в панели); NULL — новые, сверху   // раскраска по атрибуту, поле и размер подписей
  ta("ALTER TABLE kml_layers ADD COLUMN fill_opacity REAL DEFAULT 0.2");
  // МТО — материально-техническое обеспечение (справка о технических средствах)
  // Гидрология: створы пересечений водотоков (routes/hydro.js); исходные данные с источниками — в data_json
  ta(`CREATE TABLE IF NOT EXISTS hydro_crossings (id TEXT PRIMARY KEY, site_id TEXT, route_name TEXT DEFAULT '', num TEXT DEFAULT '', name TEXT DEFAULT '',
    kind TEXT DEFAULT 'водоток', pk TEXT DEFAULT '', lat REAL, lng REAL, sort INTEGER DEFAULT 0, data_json TEXT DEFAULT '{}',
    created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')))`);
  ta("CREATE INDEX IF NOT EXISTS idx_hydro_site ON hydro_crossings(site_id)");
  // история правок водотока: кто, когда, что поменял; snap — состояние ДО правки (не чаще раза в 10 мин, routes/hydro.js)
  ta(`CREATE TABLE IF NOT EXISTS hydro_history (id INTEGER PRIMARY KEY AUTOINCREMENT, crossing_id TEXT NOT NULL, at TEXT DEFAULT (datetime('now')),
    user TEXT DEFAULT '', changed TEXT DEFAULT '', snap TEXT)`);
  ta("CREATE INDEX IF NOT EXISTS idx_hydro_hist ON hydro_history(crossing_id, id)");
  ta("CREATE TABLE IF NOT EXISTS mto_items (id TEXT PRIMARY KEY, category TEXT DEFAULT '', name TEXT NOT NULL, quantity TEXT DEFAULT '', year TEXT DEFAULT '', condition TEXT DEFAULT 'Исправен', ownership TEXT DEFAULT '', notes TEXT DEFAULT '', sort_order INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now')))");

  // ── field_* tables (полевые материалы) ────────────────────
  ta(`CREATE TABLE IF NOT EXISTS field_boreholes (
    uuid TEXT PRIMARY KEY,
    site_id TEXT, volume_id TEXT, vol_progress_id TEXT,
    lat REAL, lng REAL, kml_point_id TEXT,
    name TEXT, planned_depth_m REAL, diameter_mm REAL,
    work_type TEXT, geomorph_desc TEXT, description TEXT,
    drill_date TEXT, brigade_info TEXT,
    imported_at TEXT DEFAULT (datetime('now')),
    imported_from_spk TEXT
  )`);
  ta("ALTER TABLE field_boreholes ADD COLUMN volume_id TEXT");
  ta("ALTER TABLE field_boreholes ADD COLUMN vol_progress_id TEXT");
  ta(`CREATE TABLE IF NOT EXISTS field_soil_layers (
    uuid TEXT PRIMARY KEY, borehole_uuid TEXT NOT NULL,
    order_idx INTEGER DEFAULT 0, soil_type TEXT, state TEXT,
    description TEXT, depth_m REAL
  )`);
  ta(`CREATE TABLE IF NOT EXISTS field_samples (
    uuid TEXT PRIMARY KEY, layer_uuid TEXT NOT NULL,
    collection_type TEXT, packaging TEXT, depth_m REAL
  )`);
  ta(`CREATE TABLE IF NOT EXISTS field_ugv (
    uuid TEXT PRIMARY KEY, borehole_uuid TEXT NOT NULL,
    order_idx INTEGER DEFAULT 0, depth_m REAL
  )`);
  ta(`CREATE TABLE IF NOT EXISTS field_mmg (
    uuid TEXT PRIMARY KEY, borehole_uuid TEXT NOT NULL,
    order_idx INTEGER DEFAULT 0, top_m REAL, bottom_m REAL, description TEXT
  )`);
  ta(`CREATE TABLE IF NOT EXISTS field_photos (
    uuid TEXT PRIMARY KEY, borehole_uuid TEXT NOT NULL,
    category TEXT, file_path TEXT, taken_at TEXT
  )`);
  ta(`CREATE TABLE IF NOT EXISTS field_imports (
    id TEXT PRIMARY KEY, filename TEXT,
    imported_at TEXT DEFAULT (datetime('now')),
    imported_by TEXT DEFAULT 'Система',
    manifest_json TEXT, counts_json TEXT,
    status TEXT DEFAULT 'ok'
  )`);
  ta("ALTER TABLE vol_progress ADD COLUMN field_borehole_uuid TEXT");

  // ── Бригады (ПГК) ──────────────────────────────────────────
  ta(`CREATE TABLE IF NOT EXISTS pgk_brigades (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    machine_id TEXT,
    notes TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT
  )`);
  ta("CREATE TABLE IF NOT EXISTS pgk_brigade_members (brigade_id TEXT NOT NULL, worker_id TEXT NOT NULL, PRIMARY KEY (brigade_id, worker_id))");
  ta("CREATE TABLE IF NOT EXISTS pgk_brigade_bases (brigade_id TEXT NOT NULL, base_id TEXT NOT NULL, PRIMARY KEY (brigade_id, base_id))");
  ta("CREATE TABLE IF NOT EXISTS pgk_brigade_sites (brigade_id TEXT NOT NULL, site_id TEXT NOT NULL, PRIMARY KEY (brigade_id, site_id))");
  ta("ALTER TABLE field_samples ADD COLUMN depth_top_m REAL");
  // правка скважины (PUT /api/field/boreholes/:uuid) пишет мёрзлость, цвет, льдистость слоя и описание УГВ — столбцы для старых баз
  ta("ALTER TABLE field_soil_layers ADD COLUMN frozenness TEXT");
  ta("ALTER TABLE field_soil_layers ADD COLUMN color TEXT");
  ta("ALTER TABLE field_soil_layers ADD COLUMN ice_content TEXT");
  ta("ALTER TABLE field_ugv ADD COLUMN description TEXT");
  ta("ALTER TABLE field_samples ADD COLUMN depth_bottom_m REAL");
  ta("ALTER TABLE volumes ADD COLUMN visible INTEGER DEFAULT 1");
  // Объёмы на слоях KML (routes/volume-sync.js)
  ta("ALTER TABLE volumes ADD COLUMN layer_id TEXT");
  ta("ALTER TABLE volumes ADD COLUMN measure_json TEXT");
  ta("ALTER TABLE volumes ADD COLUMN amount2 REAL");
  ta("ALTER TABLE vol_progress ADD COLUMN source TEXT DEFAULT 'manual'");
  ta("ALTER TABLE vol_progress ADD COLUMN amount2 REAL");
  ta("ALTER TABLE vol_progress ADD COLUMN feature_uid TEXT");
  ta("CREATE INDEX IF NOT EXISTS idx_volumes_layer      ON volumes(layer_id)");
  // План вахт (календарь смен): будущий заезд, ещё не состоявшийся
  ta("ALTER TABLE worker_shifts ADD COLUMN planned INTEGER DEFAULT 0");
  // Документы сотрудника (досье): удостоверения, допуски, медосмотры — со сроком действия
  ta("CREATE TABLE IF NOT EXISTS worker_docs (id TEXT PRIMARY KEY, worker_id TEXT NOT NULL, title TEXT NOT NULL, number TEXT DEFAULT '', issued TEXT, expires TEXT, notes TEXT DEFAULT '', created_at TEXT DEFAULT (datetime('now')))");
  ta("CREATE INDEX IF NOT EXISTS idx_wdocs_worker       ON worker_docs(worker_id)");

  // Реестр известных клиентов (для присутствия и настройки прав офлайн-пользователям)
  ta("CREATE TABLE IF NOT EXISTS known_clients (client_id TEXT PRIMARY KEY, name TEXT DEFAULT '', first_seen TEXT DEFAULT (datetime('now')), last_seen TEXT DEFAULT (datetime('now')))");

  // ── Индексы на FK-колонки (горячие выборки) ────────────────
  ta("CREATE INDEX IF NOT EXISTS idx_workers_base       ON pgk_workers(base_id)");
  ta("CREATE INDEX IF NOT EXISTS idx_machinery_base     ON pgk_machinery(base_id)");
  ta("CREATE INDEX IF NOT EXISTS idx_equipment_base     ON pgk_equipment(base_id)");
  ta("CREATE INDEX IF NOT EXISTS idx_materials_base     ON materials(base_id)");
  ta("CREATE INDEX IF NOT EXISTS idx_volumes_site       ON volumes(site_id)");
  ta("CREATE INDEX IF NOT EXISTS idx_volprog_site       ON vol_progress(site_id)");
  ta("CREATE INDEX IF NOT EXISTS idx_volprog_volume     ON vol_progress(volume_id)");
  ta("CREATE INDEX IF NOT EXISTS idx_progress_site      ON progress_items(site_id)");
  ta("CREATE INDEX IF NOT EXISTS idx_sitetasks_site     ON site_tasks(site_id)");
  ta("CREATE INDEX IF NOT EXISTS idx_kamrep_site        ON kameral_reports(site_id)");
  ta("CREATE INDEX IF NOT EXISTS idx_kamrem_report      ON kameral_remarks(report_id)");
  ta("CREATE INDEX IF NOT EXISTS idx_actlog_site        ON activity_log(site_id)");
  ta("CREATE INDEX IF NOT EXISTS idx_sitebases_base     ON site_bases(base_id)");
  ta("CREATE INDEX IF NOT EXISTS idx_photos_entity      ON photos(entity_type, entity_id)");
  ta("CREATE INDEX IF NOT EXISTS idx_matlog_material    ON materials_log(material_id)");
  ta("CREATE INDEX IF NOT EXISTS idx_shifts_worker      ON worker_shifts(worker_id)");
  ta("CREATE INDEX IF NOT EXISTS idx_moves_machine      ON machine_moves(machine_id)");
  ta("CREATE INDEX IF NOT EXISTS idx_kml_site           ON kml_layers(site_id)");
  ta("CREATE INDEX IF NOT EXISTS idx_fuel_base          ON fuel_reserves(base_id)");
  ta("CREATE INDEX IF NOT EXISTS idx_fueltx_base        ON fuel_transactions(base_id)");
  ta("CREATE INDEX IF NOT EXISTS idx_spare_group        ON spare_parts(group_id)");
  ta("CREATE INDEX IF NOT EXISTS idx_fb_site            ON field_boreholes(site_id)");
  ta("CREATE INDEX IF NOT EXISTS idx_fsoil_borehole     ON field_soil_layers(borehole_uuid)");
  ta("CREATE INDEX IF NOT EXISTS idx_fsamples_layer     ON field_samples(layer_uuid)");   // проба привязана к слою грунта (у пробы нет borehole_uuid)
  ta("CREATE INDEX IF NOT EXISTS idx_fugv_borehole      ON field_ugv(borehole_uuid)");
  ta("CREATE INDEX IF NOT EXISTS idx_fmmg_borehole      ON field_mmg(borehole_uuid)");
  ta("CREATE INDEX IF NOT EXISTS idx_fphotos_borehole   ON field_photos(borehole_uuid)");
  // частые запросы: уведомления каждые 30 с у каждого, журнал действий, очередь выгрузок
  ta("CREATE INDEX IF NOT EXISTS idx_notif_recipient    ON notifications(recipient, is_read)");
  ta("CREATE INDEX IF NOT EXISTS idx_actlog_created     ON activity_log(created_at)");
  ta("CREATE INDEX IF NOT EXISTS idx_demjobs_status     ON dem_jobs(status)");
  // статистика для планировщика запросов SQLite (быстро; при запуске и раз в сутки)
  ta("PRAGMA optimize");
  setInterval(() => { try { _db.pragma('optimize'); } catch (e) {} }, 24 * 3600 * 1000).unref();

  return _db;
}

// ── API совместимый с sql.js ───────────────────────────────

function all(db, sql, p = []) {
  try {
    return db.prepare(sql).all(...p);
  } catch (e) {
    console.error('SQL all:', e.message, sql.slice(0, 80));
    return [];
  }
}

function get(db, sql, p = []) {
  try {
    return db.prepare(sql).get(...p) || null;
  } catch (e) {
    console.error('SQL get:', e.message, sql.slice(0, 80));
    return null;
  }
}

function run(db, sql, p = []) {
  try {
    db.prepare(sql).run(...p);
  } catch (e) {
    console.error('SQL run:', e.message);
    throw e;
  }
}

// saveDb — не нужен (better-sqlite3 пишет напрямую),
// оставлен как no-op для обратной совместимости
function saveDb() {}

module.exports = { getDb, all, get, run, saveDb, DB_PATH };
