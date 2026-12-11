# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Running the App

```bash
npm install
node server.js
# Runs on http://localhost:3000
```

No build step. On first run, `survey.db` (SQLite) and `public/uploads/` are created automatically.

**Tests:** `npm test` (= `node tests/run.js`, Node's built-in test runner, no extra dependencies). Every API test
starts its own server on a temporary database (`PGK_DB`, `PGK_BACKUP_DIR`, `PGK_NO_BROWSER` env vars), so
`survey.db` is never touched. `tests/06-ui.test.js` runs only if Playwright is installed (`PW_CHROMIUM` = path to
Chromium). Also available as Admin → Обновление → «🧪 Самопроверка» and `start.bat` → 7.

**Optional dependencies for DEM terrain processing:**
- GDAL/OSGeo4W (`C:\OSGeo4W\bin` on Windows, `/usr/bin` on Linux)
- Python 3 with `osgeo` bindings (for `dem_export.py`)

`dem-processor.js` fails gracefully if GDAL is absent; all other features work without it.

## Architecture

**Backend — Node.js/Express**

- `server.js` — app entry point, Express setup, auto-backup scheduler
- `database.js` — SQLite schema definitions and `wrap()`/transaction helpers
- `routes/` — one file per domain: `sites.js`, `bases.js`, `pgk.js`, `cargo.js`, `tasks.js`, `misc.js`, `realtime.js`
- `dem-processor.js` — GDAL orchestration for ArcticDEM STAC data → GeoTIFF → DXF pipeline; network reads use `NET_ENV` (parallel COG range requests, merged ranges, 1 MB chunks, retries) and, only for ArcticDEM URLs, `NET_READ_CFG` (`GDAL_DISABLE_READDIR_ON_OPEN=EMPTY_DIR` — not global: local JPG/TIF need their .jgw/.aux.xml sidecars)
- `ground_filter.py` + `ground.js` — «земля» вместо крон и крыш (ArcticDEM — модель поверхности): маска «где чистить» = OSM (лес, кустарник, здания; Overpass ячейками 0,05°, кэш `dem_tiles/osm_ground`, ошибка — 10 мин не спрашиваем) + «щётка» по рельефу (доля ячеек выше открытия на 2 м) + области вручную (`app_settings.dem_ground_areas`, mode add/skip); фильтр — постепенное морфологическое открытие 6/12/24/40 м (только numpy, скользящий min/max удвоением) + крупные строения `_buildings` (выше открытия окном 80/160 м на 2 м и край — отвесные стены, уклон ≥ 1,2 на ≥ половине края; связные области `_label` без scipy; холмы, бровки и насыпи с пологими откосами не трогаются); ход — `PROGRESS <pct> <текст>` в stderr → `ground.js` (spawn) → onProgress → SSE `flood_progress` (полоса в блоке мастера, проценты в «Анализе рельефа»), убранное заполняется `gdal.FillNodata` + сглаживание, не выше поверхности. Вызов в `_fetchDemWgs()` (выгрузка, `demCached` → анализ/затопление; ключ кэша с `_g<hash областей>`) и `_sampleElevationsAtPoints()` (профили); включатель `app_settings.dem_ground` (по умолчанию вкл., меняет администратор), параметр запроса `ground` (true/false) важнее; `/api/dem/ground` (GET/PUT), `/api/dem/ground-mask` (контуры убранного); compare в terrain_analysis.py — `ground_cmp` «как снято / после очистки» по точкам; уверенные контуры леса `areas_conf` (лес по снимку с рельефом, `kind:'forest_sat'`; подложка — выбор в блоке `DW.groundSrc` (список `SAT_SRC_OPTIONS` из sat-classify.js, общий с ситуацией; пусто — как у выгрузки), `groundSatSource()`, название в мастере и readme; без крон — «найден, но не срезан» (`conf_ha`, `conf_nocanopy`), на карте пунктиром): высота леса `_conf_with_canopy`: ступенька у опушки на каждом участке (полоса 0–10 м внутри против 5–15 м снаружи, окрестность ~25 м) → разносится вглубь контура (FillNodata) → поле H; в run() внутри контуров ищутся отметки, пробившие до земли (`hits`: у минимума ±5 м и ниже максимума ±10 м на max(1 м, ½H)), земля по ним — FillNodata (вне контура — очищенная поверхность), доверие — густота отметок в окне ~60 м (`GAP_DENS` 1 %), где отметок мало — из поверхности вычитается H там, где H ≥ порога; отметки земли не меняются (`gap_pts`, `gap_pct`) (поле в мастере `DW.groundStep` → `groundAreas.canopy_step`, по умолчанию 2,5 м; плавно, без «всё или ничего»; медиана ступеньки — `conf_step`); кайма 10 м — обычным фильтром; `groundAreas` в `/api/dem/export` и очереди — из `groundAreasFor()` (снимок + слой ситуации); UI `public/js/ground-ui.js` — блок в мастере выгрузки (шаг «Параметры», `groundWizardHtml`: галочки, «Показать, где будет убрано», «＋/－ области»), галочка в «Анализе рельефа»; тест `tests/29-ground.test.js` + `tests/ground_synth.py`
- `flood_zones.py` — flood zones below a БСВ-77 level (called from `floodZones()` in dem-processor.js, `/api/dem/flood`; UI in `public/js/flood.js`)
- `terrain_analysis.py` — contours (on-map, labelled), slope, flow lines, watershed, survey comparison (`/api/dem/analysis`, UI `public/js/terrain-ui.js`); `gis_ops.py` — buffer/clip/difference/select/dissolve (`/api/gis/op`, UI `public/js/gis-tools.js`)
- `situation.js` — «ситуация» для выгрузки рельефа: OSM (Overpass) → классы → DXF по шаблону ПурГеоКом (`situation-template.json`: слои, упрощённые типы линий и блоки условных знаков из Osnova_2015), дописывается в DXF горизонталей (cp1251); маршруты `/api/situation/*`, UI `public/js/dem-situation.js`; `public/js/sat-classify.js` — оконтуривание по спутниковой подложке в браузере (вода/лес/луг/болото/грунт по цвету и фактуре, пороги по снимку, контуры по рёбрам пикселей; с рельефом — `/api/dem/grid` → `_satDemFeat`: шероховатость в окне ~10 м и высота над морфологическим открытием ~150 м: мелкая фактура `FT` по исходным пикселям (окно ~5 м): вода гладкая, кроны зернистые даже в тени — работает и когда рельеф сглажен; вода — тёмное И гладкое И низко/ровно, тень в лесу и тёмная хвоя — лес, болото — светлее, глаже и у основания; дороги и просеки — `satRoads` (класс 7): линейный детектор по 8 направлениям «ось ~30 м против двух сторон в 10 м» по яркости (цвет не важен — ось отличается от обеих сторон), с рельефом — гладкий коридор в лесу и насыпь; гребни, гистерезис, сборка в линии, склейка разрывов ≤ 25 м, отсев: вода по обе стороны / тёмная и ниже сторон / тёмная без насыпи и коридора / вдоль берега (вода с одной стороны) / по сторонам разные классы (край контуров) / «дорога» ближе 15 м к воде со слабым откликом и без грунта на оси / внутри площадки / параллельные ближе 9 м; от 100 м; зелёный коридор в лесу — `cutline`, иначе `road_dirt`; отсыпки — `_satFills` (класс 8 → `fill`, слой «Контур отсыпки»): грунт, склеенный закрытием ~6 м, ≥ 0,2 га, не у воды, пёстрый (мелкая фактура ≥ 10 — техника, колеи, строения) или приподнятый ≥ 0,4 м); с ситуацией DXF пишется в формате 2000 (`dxf2000.js`, основа `dxf2000-skeleton.dxf`)
- `routes/dashboard.js` — сводка «📊 Дашборда» (`/api/dashboard`): объёмы план/факт, темп и прогноз, отставание, лента, «требует внимания», вахты; UI `public/js/dashboard.js` (блоки настраиваются, обновление по SSE)
- `routes/layer-history.js` — корзина слоёв (`layer_trash`, 7 дней, `/api/layers-trash`) и версии слоя (`layer_versions`, авто-снимок перед изменением не чаще раза в 15 мин, `/api/layers/:id/versions`); UI `public/js/layer-history.js`
- `routes/usage.js` — учёт использования (middleware: человек, функция, трафик, время сервера → `usage_daily`; браузерные действия — `POST /api/usage`, `public/js/usage.js`), Администрирование → «📈 Активность» и нагрузка в «Онлайн» (`/api/admin/usage*`)
- `routes/backups-admin.js` — Администрирование → «💾 Резервные копии»: все копии, место, удаление выбранных и старше N дней (самая свежая остаётся), `/api/admin/backups*`
- `routes/dbinfo.js` — Администрирование → «🗄 Состав базы»: таблицы с описаниями, записи, размер (dbstat), папки, крупные слои (`/api/admin/dbinfo`)
- `routes/dem-jobs.js` — background DEM export queue (`/api/dem/jobs`), archives in `exports/` next to the DB
- `satellite-fetcher.js` — downloads Esri World Imagery tiles and assembles JPEG+JGW worldfile
- `dxf-writer.js` — minimal DXF R12 format builder for CAD export
- Поверхность треугольниками (по желанию, мастер выгрузки «▲ Поверхность треугольниками», `tin: {on, step}`): `dem_export.py` — регулярная сетка из заполненного растра, ячейка = 2 × `3DFACE` (слой `POVERHNOST_TIN`), цвет — ACI по средней высоте (палитра `TIN_STOPS` синий → коричневый по 1–99 % высот), авто-шаг ≤ ~300 тыс. граней, легенда в readme (`export_info.json`); `dxf2000.js` переносит `3DFACE` (AcDbFace); тест `tests/30-tin.test.js`

**Frontend — Vanilla JS SPA**

- `public/index.html` — single HTML entry point with all modal scaffolding
- `public/js/globals.js` — shared mutable state (`window.sites`, `window.bases`, etc.)
- `public/js/map.js` — Leaflet integration, base/overlay layer management
- `public/js/panel.js` — right-side detail panel with tab switching (906 lines, central UI hub)
- `public/js/pgk.js` — largest module: personnel, machinery, equipment, materials (ПГК)
- `public/js/ui.js` — modal dialogs, notifications, toast system

No framework, no bundler — raw DOM manipulation via `getElementById`/`innerHTML`.

- `public/js/lazy-libs.js` — XLSX, Chart, html2canvas are NOT in index.html: loaded in the background after start, or synchronously on first access to `window.XLSX`/`Chart`/`html2canvas` (code using them needs no changes)
- `server.js` serves index.html with `?v=<size+mtime>` on every local js/css/vendor URL; such URLs get `Cache-Control: immutable` (1 year), unversioned ones stay `no-cache`
- `public/js/outbox.js` — очередь правок при обрыве связи: PUT/PATCH/DELETE к `/api/…`, упавшие по сети, копятся в `localStorage pgk_outbox` (подряд идущие PUT одного адреса склеиваются), вызывающему коду — 202 с телом запроса; досылаются по порядку через обычный `fetch` (заголовок `X-Outbox`), когда связь вернётся; значок «📥 N» у точки связи. POST не копится (нужен номер записи). Подключается последним — внешняя обёртка fetch
- `public/js/tb-fit.js` — header overflow («Ещё ▾»), coordinate bar vs map toolbar overlap
- Вкладка «💧 Гидрология» (гидрологическая глава ИГМИ; перерисовка `hyRender` сохраняет фокус, курсор и набранный текст поля — `_hyFocusKey`; ориентировочный урез — `hydroGuessUrez` (1) ровная полоса воды у дна в рельефе: уровень с наибольшим приростом ширины, разброс ≤ 0,15 м; 2) подошвы берегов — уклон на базе 5 м ≥ 8 %; 3) полоса с разбросом ≤ 0,35 м; V-образное дно — null; на профиле кружки «≈ урез», с заданным уровнем — «урез» на пересечениях, если не определился — причина у поля уровня), подсказка «принять» у поля уровня и урезы заранее в «📈 По урезам»): `routes/hydro.js` (таблица `hydro_crossings`, данные створа с источниками в `data_json`, нормативы — `app_settings.hydro_norms`; история правок — `hydro_history`: кто/когда/что по-русски, снимок состояния до правки не чаще раза в 10 мин или при смене человека, `…/history`, `…/restore`, UI «🕘 История» в карточке); расчёты без DOM — `public/js/hydro-calc.js` (размыв по ВСН 163-83 — Прил. И, смещение берега — табл. 5.23, Маннинг — Прил. Ж, расходы — редукционная формула по СП 529.1325800.2023 (`HYDRO_QDOC`, заменил СП 33-101-2003; в текстах и главе — эта ссылка), мин. сток — Прил. К, схема СТО); UI от карты — `hydro-panel.js` (кнопка «💧 Гидрология» нижней панели карты `#tool-hydro` → `switchView('hydro')` = карта + панель справа; «＋ Добавить водоток» → щелчок по карте, имя из OSM, ПК по трассе; карточка при наведении на точку; карточка по шагам Место → Поперечник → Расходы → Уровни → Размыв → Берега; выгрузки с правкой заголовков), `hydro.js` (данные, импорт, нормативы, сводная таблица размыва), `hydro-hyd.js` (`hyDrawLine` — ЛКМ точка, перетаскивание, ПКМ меню через onMapRClick → `_hyDrawCtx`; линии уклона хранятся в участке и правятся на карте; границы участков «от/до ПК» — `hySegPick` на профиле (ПК у курсора, по оси тоже, притягивание к точкам профиля и границам соседних участков); поперечник: из линии KML — Z вершин или рельеф, по линии на карте, «📈 Профиль» `hySectionTable` — точки правятся на графике (щелчок — новая, перетаскивание — отметка, ПКМ — удалить) и таблицей, «⚙ Шаг и сглаживание» — сразу сохраняется в водоток (`hyProfTransform` = `hyResample` + `hySmooth`, края/дно/урезы не двигаются, предпросмотр оранжевой линией), промеры (щелчки по графику); уровни), `hydro-ichart.js` (`hyIChart` — общий интерактивный график поперечника для «Профиля», «Промеров» и «Уровня по урезам» `hyUvFromProfile`: колёсико — масштаб у курсора, перетаскивание — сдвиг или точка, вид в `cfg.st` не сбивается правками), `hydro-secimp.js` («📂 Импорт» поперечника: DXF — `hyDxfLines` (LWPOLYLINE, POLYLINE/3D, цепочки LINE), пересчёт «1 ед. = 1 м» / масштабный профиль 1:N·1:M + отметка левой точки (масштабы из надписей чертежа) / 3D-линия по Z; Excel/ODS, CSV/TXT/TSV/DAT/PRN/XYZ — разделитель и кодировка UTF-8/1251 сами, столбцы расстояние·отметка / ПК·плюс·отметка / X·Y·отметка, KML/GPX/GeoJSON с Z → «📈 Профиль»), `hydro-sheet.js` (масштаб профиля — `data.sheet.{h,v}` или авто; ординаты и подписи под профилем — `hsPickOrd`, не чаще 3 мм, края/дно/урезы обязательно, подпись справа от линии; шапки таблиц переносятся; в DXF «—»/«…» заменяются — их нет в шрифтах AutoCAD; лист гидравлического расчёта «как в отчёте» → SVG/PNG/DXF; на профиле листа — УВВ всех обеспеченностей (пунктир по ширине воды), урез, линия предельного размыва Нр и стрелка «hразм» от дна, подписи справа без наложений; профиль с размывом — и на шаге «Размыв»), `hydro-charts.js` (читаемые графики профиля и кривых Q/W/V — карточка и Word; на профиле УВВ 1/2/3/5/10 %, урез, линия размыва, «≈ урез по рельефу»), `hydro-zoom.js` (щелчок по графику — крупно, под курсором расстояние/отметка или значение кривой), `hydro-bank.js`, `hydro-q.js` (расходы; «📡 По рельефу» → щелчок по карте (`hyDrawLine` max 1) → окно: «определить автоматически» — `/api/dem/analysis` watershed в квадрате 4→8→16→32→38 км, пока контур касается края (`hyBasinTouchesEdge`), или «задать область вручную» — рисование «Рельефа» через `_floodAreaCb`; ход — `hyProgHtml` (шаги, полоса, время, «сервер молчит N с»); сервер для водосбора/линий стока качает рельеф в разрешении сетки расчёта — `analysisRes` в dem-processor.js: 10 м-мозаика и обзоры COG через `-tr`, такой тайл не кэшируется в dem_tiles; результат в `qmax.basin`/`basin_stats`, контур на карте, слой, KML/DXF, «🗑 Удалить» — `hyBasinDel`), `hydro-find.js` («🔎 Найти на трассе»: трасса — слоем или щелчком по KML-линии на карте (`hyFindPick`, подсветка `hyFindHi`, только эта линия / весь слой — `hyFindLines`); линии стока по рельефу (`/api/dem/analysis` mode=flow, `vertex_acc` — площадь в каждой вершине) кусками трассы по 4 км в полосе ±1–3 км → пересечения с трассой (`hyCrossings`), ПК, оценка площади (`src.A='flowest'`), имя из OSM, «врез» по профилю ±60 м — по умолчанию отмечены врез ≥ 0,5 м / A ≥ 1 км² / есть в OSM; создание с поперечником вдоль трассы и уклоном по линии стока: `hyFlowPath` склеивает линии стока через слияния, `hyFlowSlice` — ± `hySlopeHalf(A)` 150–600 м вдоль русла, `hySlopeCalc` — МНК по отметкам; `src.I0='flowauto'`). Уклон в «Уровнях»: «🌊 Авто» (`hySlopeAuto` — линии стока у створа), «📡» (линия руками), число вручную (линия уклона удаляется); линия уклона правится на карте, `hydro-check.js` (`hyChecks` — проверка правдоподобия: уровень выше краёв поперечника, расходы не по убыванию, нетипичные n и уклон, площадь не по типу, оценочная площадь, размыв выше дна, Н5 вручную ≠ расчёт; блок «⚠ Проверка» в карточке, в списке, в подсказке точки и в окне выгрузок; `hyStatus` — цвет точки: красный не рассчитан / жёлтый замечания / зелёный готов), `hydro-chapter.js` («📘 Глава в Word» в окне выгрузок: `hyChapterBody` — текст раздела по шаблону с цифрами объекта (сколько и каких водотоков, диапазоны площадей, Q1%, уровней, скоростей, размыва, смещения берега) и сводные таблицы с нумерацией «Таблица N.k», размыв — альбомным листом через `<!--SR-LAND-->`; по желанию — гидравлический расчёт по створам; Word — `_srWord`), `hydro-out.js` (окно выгрузок с готовностью `hyReady` — что не хватает и на каком шаге, `hyReadyGate` перед каждой выгрузкой; DXF на профили), `hydro-export.js` (ведомость размыва). Формулы сверены с таблицами отчёта — `tests/27-hydro.test.js`

**Real-time updates**

SSE endpoint `/api/events` broadcasts changes to all connected clients. After any write operation, the server calls `broadcast()` from `realtime.js` so all tabs stay in sync.

**Undo pattern**

DELETE routes return the deleted row as JSON. The client shows a 10-second toast; if the user clicks undo, the client POSTs to `/api/restore` with the saved row data.

## Database

SQLite (`survey.db`, WAL mode). No ORM — raw prepared statements via `better-sqlite3`.

Key tables: `sites`, `bases`, `site_bases`, `volumes`, `vol_progress`, `pgk_workers`, `pgk_machinery`, `pgk_equipment`, `materials`, `cargo_orders`, `kameral_reports`, `kml_layers`, `activity_log`, `app_settings`.

Settings (backup interval, max backups) are stored as key-value rows in `app_settings`.

## Conventions

- Source files contain heavy Cyrillic comments and some Cyrillic variable/table names — this is intentional (Russian-language project).
- Frontend state lives on `window.*` globals; components read/write these directly.
- API body size limits: 8 MB global, 50 MB for `/api/layers` and `/api/sites` (GeoJSON uploads).
- File uploads (photos) via `multer`, max 15 MB, stored in `public/uploads/`.
