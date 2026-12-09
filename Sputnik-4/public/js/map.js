// ── Подложка при открытии: по умолчанию — та, что задал администратор (app_settings
// default_basemap = {name, v}); свой выбор браузер помнит (localStorage), пока админ
// не сменит подложку по умолчанию (новое v — у всех снова его подложка).
function _mapBaseSet(name){
  const L2=window._mapBaseLayers||{},lay=L2[name];if(!lay||map.hasLayer(lay))return;
  Object.values(L2).forEach(l=>{if(map.hasLayer(l))map.removeLayer(l);});
  lay.addTo(map);map.fire('baselayerchange',{layer:lay,name});
}
async function _mapBaseInit(){
  let def=null;try{def=(await fetch(`${API}/app-settings/default_basemap`).then(r=>r.json())).value;}catch(e){}
  let mine=null;try{mine=JSON.parse(localStorage.getItem('basemap')||'null');}catch(e){}
  const v=def&&def.v||0;
  const name=mine&&mine.name&&(mine.v||0)===v?mine.name:(def&&def.name);
  if(name&&window._mapBaseLayers[name])_mapBaseSet(name);
  map.on('baselayerchange',e=>{try{if(e&&e.name&&window._mapBaseLayers[e.name])localStorage.setItem('basemap',JSON.stringify({name:e.name,v}));}catch(x){}});
}
function initMap(){
  // вид карты — как в прошлый раз (иначе после загрузки данных — по всем объектам, см. loadAll)
  let _mv=null;try{_mv=JSON.parse(localStorage.getItem('map_view')||'null');}catch(e){}
  const _mvOk=_mv&&Number.isFinite(_mv.lat)&&Number.isFinite(_mv.lng)&&Number.isFinite(_mv.z);
  window._mapViewRestored=!!_mvOk;
  map=L.map('map',{center:_mvOk?[_mv.lat,_mv.lng]:[62,55],zoom:_mvOk?_mv.z:5,zoomControl:false,attributionControl:false,maxZoom:21});
  let _mvT=null;map.on('moveend',()=>{clearTimeout(_mvT);_mvT=setTimeout(()=>{try{const c=map.getCenter();localStorage.setItem('map_view',JSON.stringify({lat:+c.lat.toFixed(6),lng:+c.lng.toFixed(6),z:map.getZoom()}));}catch(e){}},400);});
  const osm=L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© OSM',maxZoom:21,maxNativeZoom:19});
  const sat=L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{attribution:'© Esri',maxZoom:21,maxNativeZoom:17});
  sat.on('tileerror',function(e){e.tile.style.display='none';});
  const gsat=L.tileLayer('https://mt{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',{attribution:'© Google',maxZoom:21,maxNativeZoom:20,subdomains:['0','1','2','3']});
  gsat.on('tileerror',function(e){e.tile.style.display='none';});
  const ghyb=L.tileLayer('https://mt{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',{attribution:'© Google',maxZoom:21,maxNativeZoom:20,subdomains:['0','1','2','3']});
  ghyb.on('tileerror',function(e){e.tile.style.display='none';});
  const esriStreet=L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',{attribution:'© Esri',maxZoom:21,maxNativeZoom:19});
  esriStreet.on('tileerror',function(e){e.tile.style.display='none';});
  const esriTopo=L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',{attribution:'© Esri',maxZoom:21,maxNativeZoom:19});
  esriTopo.on('tileerror',function(e){e.tile.style.display='none';});
  const topo=L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',{attribution:'© OpenTopoMap (CC-BY-SA)',maxZoom:17,subdomains:['a','b','c']});
  const carto=L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png',{attribution:'© OpenStreetMap contributors © CARTO',maxZoom:21,maxNativeZoom:19,subdomains:['a','b','c','d']});
  const rosreestr=L.tileLayer('https://fsgs.cgkipd.ru/eeko/tile/56/{z}/{x}/{y}.png',{attribution:'© Росреестр / ЦГКИПД',maxZoom:18,maxNativeZoom:18});
  rosreestr.on('tileerror',function(e){e.tile.style.display='none';});
  // Топокарты ГГЦ и Генштаба — тайлы сервиса nakarte.me (схема TMS: ось Y снизу вверх);
  // выше своего масштаба тайлы растягиваются (maxNativeZoom)
  const nk=(path,nz)=>{const l=L.tileLayer(`https://{s}.tiles.nakarte.me/${path}/{z}/{x}/{y}`,{attribution:'Топокарты © ГГЦ / ГШ, тайлы nakarte.me',tms:true,maxZoom:21,maxNativeZoom:nz,subdomains:['a','b','c']});l.on('tileerror',function(e){e.tile.style.display='none';});return l;};
  const ggc250=nk('ggc250',15),ggc500=nk('ggc500',14),ggc1k=nk('ggc1000',13),ggc2k=nk('ggc2000',12);
  const gsh250=nk('topo250',15),gsh500=nk('topo500',14),gsh1k=nk('topo1000',13),gsh10k=nk('topo001m',10);
  sat.addTo(map);
  window._mapBaseLayers={'🗺 Карта':osm,'🛰 Спутник':sat,'🛰 Спутник Google':gsat,'🗺 Гибрид Google':ghyb,'🗺 Росреестр':rosreestr,'🗺 Улицы ESRI':esriStreet,'🗻 Топо ESRI':esriTopo,'🗻 Топо':topo,'🌍 Светлая':carto,
    '📜 GGC 250 m — ГГЦ 1:25 000':ggc250,'📜 GGC 500 m — ГГЦ 1:50 000':ggc500,'📜 GGC 1 km — ГГЦ 1:100 000':ggc1k,'📜 GGC 2 km — ГГЦ 1:200 000':ggc2k,
    '📜 Topo 250 m — Генштаб 1:25 000':gsh250,'📜 Topo 500 m — Генштаб 1:50 000':gsh500,'📜 Topo 1 km — Генштаб 1:100 000':gsh1k,'📜 Topo 10 km — Генштаб 1:1 000 000':gsh10k};
  window._mapLayerCtrl=L.control.layers(window._mapBaseLayers,{},{position:'topright'}).addTo(map);
  _mapBaseInit();
  L.control.zoom({position:'bottomright'}).addTo(map);
  // Pane для точечных объёмов — поверх vpLayers и KML
  map.createPane('volPointsPane');
  map.getPane('volPointsPane').style.zIndex=640;
  // Панель для +фактов — поверх ВСЕХ слоёв KML (KML-точки лежат в markerPane=600).
  // Рендерер SVG (не canvas): пустые области не перехватывают наведение/клики по нижним слоям.
  map.createPane('factsPane');
  map.getPane('factsPane').style.zIndex=630;
  map.on('click',onMapClick);
  map.on('contextmenu',onMapRClick);
  map.on('zoomend',_updateKmlLabelScale);
  document.addEventListener('click',e=>{if(!e.target.closest('#ctx'))hideCtx();});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'){if(typeof modalUserClose==='function'&&document.getElementById('mov').classList.contains('open'))modalUserClose();else closeModal();cancelMode();clearRuler();}if((e.ctrlKey||e.metaKey)&&e.key==='z'){e.preventDefault();undoLast();}if(e.key==='z'&&!e.ctrlKey&&!e.metaKey&&rulerActive){rulerUndoLast();}});
  // Инициализация слоёв рельефа (terrain.js)
  setTimeout(initTerrain, 100);
  // Инициализация менеджера KML слоёв
  setTimeout(initKmlManager, 150);
}

function onMapClick(e){
  // если контекстное меню открыто — просто закрываем его, не обрабатываем клик по карте
  if(document.getElementById('ctx').classList.contains('show')){hideCtx();return;}
  hideBCard();
  if(moveMode==='base'){doMoveBase(e.latlng);return;}
  if(moveMode==='machine'){doMoveMachine(e.latlng);return;}
  if(mapMode==='base'){openAddBaseModal(e.latlng.lat,e.latlng.lng);return;}
  if(mapMode==='machine'&&machinePlaceId){placeMachineOnMap(e.latlng.lat,e.latlng.lng);return;}
}
function onMapRClick(e){
  e.originalEvent.preventDefault();
  if(window._hyDrawCtx){window._hyDrawCtx(e);return;}   // рисование в гидрологии — своё меню (завершить/отменить)
  if(typeof _epActive!=='undefined'&&_epActive){_epFinish(e);return;}
  if(typeof _kmvActive!=='undefined'&&_kmvActive){_kmvCancel();return;}
  if(typeof _kdActive!=='undefined'&&_kdActive){_kdRClick(e);return;}
  if(typeof _ksActive!=='undefined'&&_ksActive){_ksRClick(e);return;}
  if(typeof _kgeActive!=='undefined'&&_kgeActive){_kgeRClick(e);return;}
  // есть выделение (Shift+рамка / Shift+щелчок) — меню действий над ним
  if(typeof kselCount==='function'&&kselCount()){kselMenu(null,e.originalEvent.clientX,e.originalEvent.clientY);return;}
  if(rulerActive){
    showCtx(e.originalEvent.clientX,e.originalEvent.clientY,[
      {i:'↩️',l:'Отменить последнюю точку',f:rulerUndoLast},
      {i:'✅',l:'Завершить замер',f:()=>{stopRuler();rulerShowResult();}},
      {sep:true},
      {i:'🗑',l:'Отменить линейку',cls:'dan',f:clearRuler}
    ]);
    return;
  }
  const hasRuler=rulerPts.length>=2;
  showCtx(e.originalEvent.clientX,e.originalEvent.clientY,[
    {i:'🔎',l:'Найти на карте',f:openMapSearch},
    {i:'⬚',l:'Выделить объекты (область) · или Shift+рамка',f:startKmlSelectMode},
    {sep:true},
    {i:'📌',l:'Поставить метку',f:()=>openPlaceMarkerModal(e.latlng)},
    {i:'〰️',l:'Нарисовать линию',f:()=>startKmlDraw('line')},
    {i:'⬛',l:'Нарисовать полигон',f:()=>startKmlDraw('polygon')},
    {i:'🔢',l:'Метка по координатам',f:()=>openCoordMarkerModal(e.latlng)},
    {sep:true},
    {i:'📍',l:'Отметка высоты (БСВ-77)',f:()=>showElevationAtPoint(e.latlng)},
    {i:'🧭',l:'Координаты точки во всех системах',f:()=>cvOpenPoint(e.latlng.lat,e.latlng.lng)},
    {sep:true},
    {i:'📏',l:'Линейка (замер расстояния)',f:()=>startRuler('line')},
    {i:'📐',l:'Замер площади и периметра',f:()=>startRuler('area')},
    ...(hasRuler?[{i:'🧮',l:'Итог замера',f:rulerShowResult},{i:'🗑',l:'Убрать замер',cls:'dan',f:clearRuler}]:[])
  ]);
}

// ═══════════════════════════════════════════════════════════
// ПОИСК ПО ОБЪЕКТАМ НА КАРТЕ (ПКМ → Найти на карте)
// Ищет по всему, что сейчас загружено: точки/линии KML, факты,
// объёмы, базы, техника. Клик по результату — перелёт + подсветка.
// ═══════════════════════════════════════════════════════════
function _msFeatureName(p){
  if(!p)return '';
  return p.name||p.Name||p.label||p.Label||p.title||p.Title||p.id||p.ID
    ||(p.sem&&p.sem.data&&p.sem.data.label)||'';
}
function _msCollectGroup(g,icon,src,idx){
  try{
    g.eachLayer(function(sub){
      const f=sub.feature;if(!f)return;
      const nm=String(_msFeatureName(f.properties)||'').trim();
      if(!nm)return;
      idx.push({nm:nm,icon:icon,src:src,
        ll:sub.getLatLng?sub.getLatLng():null,
        bounds:(!sub.getLatLng&&sub.getBounds)?sub.getBounds():null});
    });
  }catch(e){}
}
function openMapSearch(){
  const idx=[];
  // KML-слои (глобальные и слои объекта)
  Object.entries(lGroups||{}).forEach(function([lid,g]){
    let lname='KML';
    try{
      const lay=(typeof layers!=='undefined'?layers:[]).find(x=>x.id===lid||('s_'+x.id)===lid);
      if(lay&&lay.name)lname=lay.name;
    }catch(e){}
    _msCollectGroup(g,'🗺',lname,idx);
  });
  // Факты и объёмы текущего объекта
  Object.values(typeof vpLayers!=='undefined'?vpLayers:{}).forEach(g=>_msCollectGroup(g,'📈','Факт',idx));
  Object.values(typeof volLayers!=='undefined'?volLayers:{}).forEach(g=>_msCollectGroup(g,'📐','Объём',idx));
  // Базы и техника
  (typeof bases!=='undefined'?bases:[]).forEach(function(b){
    if(b.lat&&b.lng)idx.push({nm:b.name,icon:'🏕',src:'База',ll:L.latLng(b.lat,b.lng)});
  });
  (typeof pgkMachinery!=='undefined'?pgkMachinery:[]).forEach(function(m){
    if(m.lat&&m.lng)idx.push({nm:m.name,icon:'🚛',src:'Техника',ll:L.latLng(m.lat,m.lng)});
  });
  window._mapSearchIdx=idx;
  showModal('🔎 Поиск на карте',
    `<input id="msearch-inp" type="search" placeholder="Имя скважины, точки, базы…" autocomplete="off"
       style="width:100%;font-size:13px;padding:8px 10px;border:1.5px solid var(--bd);border-radius:var(--rs);background:var(--s2);color:var(--tx);outline:none"
       oninput="mapSearchRender(this.value)" onkeydown="if(event.key==='Enter')mapSearchGoFirst()">
     <div style="font-size:10px;color:var(--tx3);margin:4px 2px 6px">Объектов на карте: <b>${idx.length}</b> · Enter — перейти к первому</div>
     <div id="msearch-res" style="max-height:300px;overflow-y:auto"></div>`,
    [{label:'Закрыть',cls:'bs',fn:closeModal}]);
  setTimeout(function(){const i=document.getElementById('msearch-inp');if(i)i.focus();},60);
  mapSearchRender('');
}
function mapSearchRender(q){
  const box=document.getElementById('msearch-res');if(!box)return;
  q=String(q||'').trim().toLowerCase();
  const idx=window._mapSearchIdx||[];
  if(q.length<1){
    box.innerHTML='<div style="padding:16px;text-align:center;color:var(--tx3);font-size:12px">Начните вводить название</div>';
    return;
  }
  const starts=[],contains=[];
  idx.forEach(function(it,i){
    const nm=it.nm.toLowerCase();
    if(nm.startsWith(q))starts.push(i);
    else if(nm.includes(q))contains.push(i);
  });
  const hits=starts.concat(contains).slice(0,40);
  window._mapSearchHits=hits;
  if(!hits.length){
    box.innerHTML='<div style="padding:16px;text-align:center;color:var(--tx3);font-size:12px">Ничего не найдено</div>';
    return;
  }
  box.innerHTML=hits.map(function(i){
    const it=(window._mapSearchIdx||[])[i];
    return `<div onclick="mapSearchGo(${i})"
      style="display:flex;align-items:center;gap:8px;padding:7px 9px;border-radius:var(--rs);cursor:pointer;font-size:12px"
      onmouseover="this.style.background='var(--s2)'" onmouseout="this.style.background=''">
      <span>${it.icon}</span>
      <span style="font-weight:600;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(it.nm)}</span>
      <span style="font-size:10px;color:var(--tx3);white-space:nowrap;max-width:120px;overflow:hidden;text-overflow:ellipsis">${esc(it.src)}</span>
    </div>`;
  }).join('');
}
function mapSearchGoFirst(){
  const hits=window._mapSearchHits||[];
  if(hits.length)mapSearchGo(hits[0]);
}
function mapSearchGo(i){
  const it=(window._mapSearchIdx||[])[i];if(!it)return;
  closeModal();
  switchView('map');
  let ll=it.ll;
  if(it.bounds){
    try{map.flyToBounds(it.bounds.pad(.4),{duration:.8});ll=it.bounds.getCenter();}catch(e){}
  } else if(ll){
    map.flyTo(ll,Math.max(map.getZoom(),16),{duration:.8});
  }
  if(ll)_mapSearchHighlight(ll,it.nm);
}
// Пульсирующая подсветка найденного объекта
function _mapSearchHighlight(ll,nm){
  if(!document.getElementById('msearch-pulse-css')){
    const st=document.createElement('style');
    st.id='msearch-pulse-css';
    st.textContent='@keyframes msPulse{0%{transform:scale(.4);opacity:.9}100%{transform:scale(1.8);opacity:0}}'+
      '.ms-pulse{width:46px;height:46px;border-radius:50%;border:3px solid #f59e0b;box-sizing:border-box;animation:msPulse 1.1s ease-out infinite}';
    document.head.appendChild(st);
  }
  const mk=L.marker(ll,{interactive:false,icon:L.divIcon({className:'',iconSize:[46,46],iconAnchor:[23,23],
    html:'<div class="ms-pulse"></div>'})}).addTo(map);
  if(nm)mk.bindTooltip(esc(nm),{permanent:true,className:'mlbl',direction:'top',offset:[0,-16]}).openTooltip();
  setTimeout(function(){try{map.removeLayer(mk);}catch(e){}},3200);
}

// ── Ссылка на объект KML: копирование + переход по ссылке ────
// Строит ссылку на текущий вид объекта (центр+зум), устойчивую к правкам слоя.
function buildKmlShareLink(layer, name, layerId){
  let center, zoom;
  try{
    if(layer.getBounds){ const b=layer.getBounds(); center=b.getCenter(); zoom=map.getBoundsZoom(b.pad(0.4)); }
    else { center=layer.getLatLng(); zoom=Math.max(map.getZoom(),17); }
  }catch(e){ try{center=layer.getLatLng();}catch(_){}
    zoom=map.getZoom(); }
  if(!center)return null;
  const p=new URLSearchParams();
  p.set('lat',center.lat.toFixed(6)); p.set('lng',center.lng.toFixed(6)); p.set('z',String(zoom));
  if(name)p.set('label',name);
  if(layerId)p.set('kml',layerId);
  const base=(typeof appBaseUrl==='function'?appBaseUrl():'')||location.origin;
  return base+location.pathname+'#'+p.toString();
}
// Надёжное копирование: clipboard API недоступен на http в LAN → fallback-модалка.
function _copyShareLink(url){
  if(!url){toast('Не удалось построить ссылку','err');return;}
  const done=()=>toast('🔗 Ссылка скопирована','ok');
  const fallback=()=>{
    showModal('🔗 Ссылка на объект',
      `<div style="font-size:11px;color:var(--tx2);margin-bottom:8px">Скопируйте ссылку (Ctrl+C) и отправьте коллеге — он перейдёт прямо к объекту.</div>
       <input id="share-link-inp" type="text" readonly value="${escAttr(url)}"
         style="width:100%;box-sizing:border-box;font-size:12px;padding:7px 9px;border:1.5px solid var(--bd);border-radius:var(--rs);background:var(--s2);color:var(--tx)">`,
      [{label:'Готово',cls:'bp',fn:closeModal}]);
    setTimeout(()=>{const i=document.getElementById('share-link-inp');if(i){i.focus();i.select();}},60);
  };
  try{
    if(navigator.clipboard&&navigator.clipboard.writeText){
      navigator.clipboard.writeText(url).then(done).catch(fallback);
    } else fallback();
  }catch(e){ fallback(); }
}
// Переход по ссылке при загрузке: перелёт + подсветка объекта.
function _handleDeepLink(){
  let params;
  try{ params=new URLSearchParams((location.hash||'').replace(/^#/,'')); }catch(e){ return; }
  const lat=parseFloat(params.get('lat')), lng=parseFloat(params.get('lng'));
  if(!isFinite(lat)||!isFinite(lng))return;
  const z=parseInt(params.get('z'))||16;
  const label=params.get('label')||'';
  const kmlId=params.get('kml')||'';
  // Если слой указан, но скрыт — показать его локально, чтобы объект было видно
  try{
    if(kmlId&&typeof layers!=='undefined'){
      const l=layers.find(x=>x.id===kmlId);
      if(l&&!lvis(l)){ lvisShow(l); try{renderLayerGroups();}catch(e){} }
    }
  }catch(e){}
  const ll=L.latLng(lat,lng);
  try{ map.flyTo(ll, Math.max(3,Math.min(20,z)), {duration:.8}); }catch(e){ try{map.setView(ll,z);}catch(_){} }
  setTimeout(function(){ try{_mapSearchHighlight(ll,label);}catch(e){} }, 850);
  // Очистить хеш, чтобы подсветка не повторялась при навигации
  try{ history.replaceState(null,'',location.pathname+location.search); }catch(e){}
}

// ═══════════════════════════════════════════════════════════
// TOOLS & MODES
// ═══════════════════════════════════════════════════════════
// Снимает «заморозку» маркеров (pointer-events:none), которую ставит режим перемещения.
// Без этого после выхода из перемещения на маркеры нельзя навести —
// курсор остаётся «ладонью» вместо указателя.
function restoreMarkerEvents(){
  document.querySelectorAll('.leaflet-marker-icon,.leaflet-marker-shadow').forEach(function(el){el.style.pointerEvents='';});
}
function setTool(t){
  // Любой переход инструмента прекращает незавершённое перемещение и «размораживает» маркеры
  if(moveMode){moveMode=null;moveData=null;}
  restoreMarkerEvents();
  mapMode=t;
  document.querySelectorAll('.mt').forEach(b=>b.classList.remove('on','onb'));
  const el=document.getElementById('tool-'+t);
  if(el)el.classList.add(t==='base'?'onb':'on');
  const msgs={base:'Кликните на карту для новой базы',machine:null};
  const bnr=document.getElementById('bnr');
  if(t==='machine'){
    mapMode='machine';
    // Если вызвано из enterPlaceMode (machinePlaceId уже установлен) — режим размещения
    if(machinePlaceId){
      bnr.className='show';
      map.getContainer().style.cursor='crosshair';
    } else {
      // Кнопка тулбара — режим «Фокус техника»: затемнить всё кроме маркеров техники
      bnr.className='';map.getContainer().style.cursor='';
      const btn=document.getElementById('tool-machine');
      const alreadyFocus=btn&&btn.classList.contains('on');
      if(alreadyFocus){
        // Выключаем режим фокуса
        setMachineryFocus(false);
        btn.classList.remove('on');
        mapMode='view';
      } else {
        if(btn)btn.classList.add('on');
        if(pgkMachinery&&pgkMachinery.length){
          renderAllMachinery();
          setTimeout(()=>setMachineryFocus(true),50);
          const placed=pgkMachinery.filter(m=>m.lat&&m.lng).length;
          toast('🚛 Фокус: техника на карте — '+placed+' ед.','ok');
        } else {
          fetch(`${API}/pgk/machinery`).then(r=>r.json()).then(mm=>{
            pgkMachinery=mm;renderAllMachinery();
            setTimeout(()=>setMachineryFocus(true),50);
            toast('🚛 Фокус: техника на карте — '+mm.filter(m=>m.lat&&m.lng).length+' ед.','ok');
          }).catch(()=>{});
        }
      }
    }
  } else if(msgs[t]){
    document.getElementById('bnr-t').textContent=msgs[t];
    bnr.className='show'+(t==='base'?' base':'');
    map.getContainer().style.cursor='crosshair';
  } else {
    bnr.className='';map.getContainer().style.cursor='';machinePlaceId=null;
  }
}
function cancelMode(){
  if(typeof _demDrawing!=='undefined'&&_demDrawing&&typeof demDrawCancel==='function'){demDrawCancel();return;}   // область выгрузки рельефа
  if(typeof VPP!=='undefined'&&VPP.on){_vppStop();return;}      // часть полигона
  if(typeof VSEG!=='undefined'&&VSEG.on){_vsegStop();return;}    // участок линии
  if(typeof MN!=='undefined'&&MN.mode){mapNotesStop();return;}
  if(typeof FL!=='undefined'&&FL.axisDraw){_flAxisDone();return;}
  if(typeof _dwPickFn!=='undefined'&&_dwPickFn){_dwKmlPickStop(true);return;}
  if(typeof _kmvActive!=='undefined'&&_kmvActive){_kmvCancel();return;}
  if(typeof _kdActive!=='undefined'&&_kdActive){_kdCancel();return;}
  if(typeof _ksActive!=='undefined'&&_ksActive){_ksCancel();return;}

  moveMode=null;moveData=null;
  restoreMarkerEvents();
  setMachineryFocus(false);
  const btn=document.getElementById('tool-machine');if(btn)btn.classList.remove('on');
  setTool('view');
}

// ── Machinery focus mode: dim all non-machinery panes ──────────────────────
let _machFocusActive=false;
function setMachineryFocus(on){
  _machFocusActive=on;
  // Panes to dim: tilePane (basemap), overlayPane (KML/GeoJSON polygons), shadowPane
  const dimPanes=['tilePane','overlayPane','shadowPane','markerPane'];
  // We only dim non-machine marker pane; machine markers are in markerPane but we
  // handle it by hiding base markers (bMarkers) and vol/kml layers via opacity
  if(on){
    // Dim tile and overlay panes
    const tp=map.getPane('tilePane');if(tp)tp.style.opacity='.25';
    const op=map.getPane('overlayPane');if(op)op.style.opacity='.18';
    // Hide base markers
    Object.values(bMarkers||{}).forEach(function(mk){
      const el=mk.getElement?mk.getElement():null;
      if(el)el.style.opacity='0.12';
    });
    // Hide volume / vp layers
    Object.values(volLayers||{}).forEach(function(g){try{g.setStyle({opacity:.08,fillOpacity:.04});}catch(e){}});
    Object.values(vpLayers||{}).forEach(function(g){try{g.setStyle({opacity:.08,fillOpacity:.04});}catch(e){}});
    // Hide KML layer groups
    Object.values(lGroups||{}).forEach(function(g){
      const el=g.getPane?null:null;
      try{if(g.setStyle)g.setStyle({opacity:.08,fillOpacity:.04});}catch(e){}
      try{g.eachLayer(function(l){const e2=l.getElement?l.getElement():null;if(e2)e2.style.opacity='.08';});}catch(e){}
    });
    // Machine markers stay full opacity — ensure they're on top
    Object.values(mMarkers||{}).forEach(function(mk){
      const el=mk.getElement?mk.getElement():null;
      if(el){el.style.opacity='1';el.style.filter='drop-shadow(0 0 6px rgba(0,120,255,.7))';}
    });
  } else {
    // Restore
    const tp=map.getPane('tilePane');if(tp)tp.style.opacity='';
    const op=map.getPane('overlayPane');if(op)op.style.opacity='';
    Object.values(bMarkers||{}).forEach(function(mk){const el=mk.getElement?mk.getElement():null;if(el)el.style.opacity='';});
    Object.values(volLayers||{}).forEach(function(g){try{g.setStyle({opacity:1,fillOpacity:.25});}catch(e){}});
    Object.values(vpLayers||{}).forEach(function(g){try{g.setStyle({opacity:1,fillOpacity:.25});}catch(e){}});
    Object.values(lGroups||{}).forEach(function(g){
      try{if(g.setStyle)g.setStyle({opacity:.8,fillOpacity:.25});}catch(e){}
      try{g.eachLayer(function(l){const e2=l.getElement?l.getElement():null;if(e2)e2.style.opacity='';});}catch(e){}
    });
    Object.values(mMarkers||{}).forEach(function(mk){
      const el=mk.getElement?mk.getElement():null;
      if(el){el.style.opacity='';el.style.filter='';}
    });
  }
}

// ═══════════════════════════════════════════════════════════
// VIEW SWITCHING
// ═══════════════════════════════════════════════════════════
function switchView(v){
  document.querySelectorAll('.nt').forEach(t=>t.classList.toggle('on',t.dataset.v===v));
  document.getElementById('dash-page').classList.toggle('show',v==='dash');
  document.getElementById('workers-page').classList.toggle('show',v==='workers');
  document.getElementById('machinery-page').classList.toggle('show',v==='machinery');
  document.getElementById('equipment-page').classList.toggle('show',v==='equipment');
  document.getElementById('materials-page').classList.toggle('show',v==='materials');
  document.getElementById('gruz-page').classList.toggle('show',v==='gruz');
  document.getElementById('gtasks-page').classList.toggle('show',v==='gtasks');
  const sp=document.getElementById('smg-page');if(sp)sp.classList.toggle('show',v==='smg');
  const fp=document.getElementById('field-page');if(fp)fp.classList.toggle('show',v==='field');
  const mp=document.getElementById('mto-page');if(mp)mp.classList.toggle('show',v==='mto');
  const cvp=document.getElementById('conv-page');if(cvp)cvp.classList.toggle('show',v==='conv');
  const bp=document.getElementById('brigades-page');if(bp)bp.classList.toggle('show',v==='brigades');
  const hyp=document.getElementById('hydro-page');if(hyp)hyp.classList.toggle('show',v==='hydro');

  document.getElementById('sidebar').style.display='flex';
  document.getElementById('mtb').style.display=(v==='map'||v==='hydro')?'flex':'none';
  if(v==='hydro'){const mt=document.querySelector('.nt[data-v="map"]');if(mt)mt.classList.add('on');}   // гидрология — режим карты (кнопка внизу)
  const th=document.getElementById('tool-hydro');if(th)th.classList.toggle('on',v==='hydro');
  if(typeof updateCoordWidgetVisibility==='function')updateCoordWidgetVisibility();
  if(v!=='map'&&_machFocusActive){setMachineryFocus(false);const btn=document.getElementById('tool-machine');if(btn)btn.classList.remove('on');_machFocusActive=false;}
  if(v==='dash'){closePanel();if(typeof loadDashboard==='function')loadDashboard();}
  if(v==='workers'){closePanel();pgkTab='workers';if(typeof loadPGK==='function')loadPGK();}
  if(v==='machinery'){closePanel();pgkTab='machinery';if(typeof loadPGK==='function')loadPGK();}
  if(v==='equipment'){closePanel();pgkTab='equipment';if(typeof loadPGK==='function')loadPGK();}
  if(v==='materials'){closePanel();pgkTab='materials';if(typeof loadPGK==='function')loadPGK();}
  if(v==='gruz'){closePanel();if(typeof loadGruz==='function')loadGruz();}
  if(v==='gtasks'){closePanel();if(typeof loadGTasks==='function')loadGTasks();}
  if(v==='smg'){closePanel();if(typeof loadSMG==='function')loadSMG();}
  if(v==='field'){closePanel();if(typeof loadField==='function')loadField();}
  if(v==='mto'){closePanel();if(typeof loadMTO==='function')loadMTO();}
  if(v==='conv'){closePanel();if(typeof loadCoordConvert==='function')loadCoordConvert();}
  if(v==='pers'){closePanel();if(typeof loadPersonnel==='function')loadPersonnel();}
  if(v==='brigades'){closePanel();if(typeof loadBrigades==='function')loadBrigades();}
  if(typeof hyModeSet==='function')hyModeSet(v==='hydro');   // гидрология — карта + панель справа
  if(v==='hydro'){closePanel();if(typeof loadHydro==='function')loadHydro();}
}

// ═══════════════════════════════════════════════════════════
// LOAD ALL
// ═══════════════════════════════════════════════════════════
async function loadAll(){
  try{
    const[sr,br,lr,mr]=await Promise.all([
      fetch(`${API}/sites`),fetch(`${API}/bases`),
      fetch(`${API}/layers`),fetch(`${API}/pgk/machinery`)
    ]);
    sites=asArr(sr.ok?await sr.json().catch(()=>null):null,sites);
    bases=asArr(br.ok?await br.json().catch(()=>null):null,bases);
    if(lr.ok){
      layers=asArr(await lr.json().catch(()=>null),layers);
      layers.forEach(l=>{ layerLabels[l.id]=!!l.show_labels; });
    } else if(!Array.isArray(layers))layers=[];
    pgkMachinery=asArr(mr.ok?await mr.json().catch(()=>null):null,pgkMachinery);
  }catch(e){
    toast('⚠️ Нет связи с сервером — запустите start.bat','err');
    sites=Array.isArray(sites)?sites:[];
    bases=Array.isArray(bases)?bases:[];
    layers=Array.isArray(layers)?layers:[];
    pgkMachinery=Array.isArray(pgkMachinery)?pgkMachinery:[];
  }
  try{renderSidebar();}catch(e){}
  try{updateStats();}catch(e){}
  try{renderLP();}catch(e){}
  try{if(kmlPanelOpen)renderKmlPanel();}catch(e){}
  try{repaintMap();}catch(e){}
  try{_fitAllOnce();}catch(e){}
}
// Первый запуск (вид карты ещё не запоминался): показать все объекты — базы, объекты и слои
function _fitAllOnce(){
  if(window._mapViewRestored||window._mapFitDone||typeof map==='undefined'||!map)return;
  let b=null;const add=(lat,lng)=>{if(!Number.isFinite(lat)||!Number.isFinite(lng))return;b=b?b.extend([lat,lng]):L.latLngBounds([lat,lng],[lat,lng]);};
  (bases||[]).forEach(x=>add(+x.lat,+x.lng));(sites||[]).forEach(x=>add(+x.lat,+x.lng));
  (layers||[]).forEach(l=>{if(typeof l.geojson!=='string'||l.geojson.length>5e6)return;let n=0;const walk=c=>{if(n>2000||!Array.isArray(c))return;if(typeof c[0]==='number'){n++;add(c[1],c[0]);}else c.forEach(walk);};
    try{const g=JSON.parse(l.geojson);(g.features||[g]).forEach(f=>f&&f.geometry&&walk(f.geometry.coordinates));}catch(e){}});
  if(!b)return;
  window._mapFitDone=true;
  if(b.getNorthEast().equals(b.getSouthWest()))map.setView(b.getCenter(),13);else map.fitBounds(b,{padding:[60,60],maxZoom:15});
}

// Поднимает все слои объёмов и прогресса поверх KML
function bringVolumesToFront(){
  try{
    Object.values(volLayers).forEach(function(g){try{g.bringToFront();}catch(e){}});
    Object.values(vpLayers||{}).forEach(function(g){try{g.bringToFront();}catch(e){}});
  }catch(e){}
}

// Единая функция перерисовки карты — вызывается из loadAll и refreshCurrent
async function repaintMap(){
  try{renderBaseMarkers();}catch(e){}
  try{renderLayerGroups();}catch(e){}
  if(activeSiteId && currentType==='site' && currentObj){
    // Если активен объект — показываем его технику и объёмы
    try{renderMachineMarkers(currentObj.bases||[]);}catch(e){}
    try{renderVolumesOnMap(currentObj.volumes||[]);}catch(e){}
    try{renderVpLayers(currentObj.vol_progress||[]);}catch(e){}
  } else if(currentType==='base' && currentObj){
    // Если активна база — показываем её технику
    try{renderMachineMarkers([currentObj]);}catch(e){}
    try{clearVolumesFromMap();}catch(e){}
  } else {
    // Ничего не выбрано — показываем всю расставленную технику
    try{renderAllMachinery();}catch(e){}
    try{clearVolumesFromMap();}catch(e){}
  }
  // Объёмы всегда поверх KML-слоёв
  setTimeout(bringVolumesToFront, 50);
}
function updateStats(){
  document.getElementById('st-s').textContent=sites.length;
  document.getElementById('st-b').textContent=bases.length;
  document.getElementById('st-w').textContent=bases.reduce((a,b)=>a+(b.workers||[]).length,0);
  const mEl=document.getElementById('st-m');
  if(mEl)mEl.textContent=pgkMachinery&&pgkMachinery.length?pgkMachinery.length:bases.reduce((a,b)=>a+(b.machinery||[]).length,0);
}

// ═══════════════════════════════════════════════════════════
// SETTINGS PANEL
// ═══════════════════════════════════════════════════════════
function applyMlblSize(px){
  px=parseInt(px,10);
  if(typeof _uisLocked==='function'&&_uisLocked('mlbl'))px=parseInt(UIS_SRV.values.mlbl,10)||px;
  document.documentElement.style.setProperty('--mlbl-fs',px+'px');
  const val=document.getElementById('mlbl-size-val');
  if(val)val.textContent=px;
  localStorage.setItem('mlbl_size',px);
}
function toggleSettingsPanel(){
  const p=document.getElementById('settings-panel');
  if(!p)return;
  p.style.display=p.style.display==='block'?'none':'block';
}
(function _initMlblSize(){
  const saved=localStorage.getItem('mlbl_size')||'13';
  applyMlblSize(saved);
  const slider=document.getElementById('mlbl-size-slider');
  if(slider)slider.value=saved;
  document.addEventListener('click',e=>{
    const panel=document.getElementById('settings-panel');
    if(panel&&panel.style.display==='block'&&!e.target.closest('#settings-panel')&&!e.target.closest('#settings-btn')){
      panel.style.display='none';
    }
  });
})();

// ═══════════════════════════════════════════════════════════
// SIDEBAR
// ═══════════════════════════════════════════════════════════

// ── Esc на карте: снять выделения ─────────────────────────────────────────
// Первый Esc закрывает окно/меню или отменяет текущий режим (рисование, выбор…) —
// это делают свои обработчики. Если же ничего такого не было, Esc убирает с карты
// выделенные области и результаты: область «Рельефа»/«Затопления», выбранные
// полигоны «По KML», зоны затопления, полигон выделения объектов.
// Состояние снимаем в фазе перехвата на window — раньше всех обработчиков Esc.
function _mapEscBusy(){
  const vis=id=>{const el=document.getElementById(id);return !!el&&getComputedStyle(el).display!=='none';};
  if(document.getElementById('mov')?.classList.contains('open'))return true;
  if(document.querySelector('#ctx.show,#tk-cols-menu,#eq-cols-menu,#search-pick,#tour-box,#help-ov.show'))return true;
  if(vis('bnr'))return true;                               // идёт режим с подсказкой сверху
  if(moveMode||mapMode!=='view')return true;
  if(typeof rulerActive!=='undefined'&&rulerActive)return true;
  if(typeof _kgeActive!=='undefined'&&_kgeActive)return true;
  if(typeof _demDrawing!=='undefined'&&_demDrawing)return true;
  const a=document.activeElement;
  if(a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))return true;
  return !document.querySelector('.nt.on[data-v="map"]');  // только на вкладке «Карта»
}
function clearMapSelections(){
  let n=0;
  if(typeof _demBbox!=='undefined'&&(_demBbox||_demRect)){demClearDraw();n++;}
  if(typeof DW!=='undefined'&&DW.kml&&DW.kml.length){DW.kml=[];if(DW.area==='kml')DW.area='';_dwKmlShow();n++;}
  if(typeof FL!=='undefined'&&(FL.layer||FL.result||FL.axisLayer)){if(FL.layer){try{map.removeLayer(FL.layer);}catch(e){}FL.layer=null;}FL.result=null;FL.area='';FL.kmlName='';FL.axis=null;if(typeof _flAxisShow==='function')_flAxisShow();n++;}
  if(typeof _ksTmp!=='undefined'&&_ksTmp){_ksCleanup();n++;}
  if(typeof TA!=='undefined'&&(TA.ov||TA.vec)){_taClear();n++;}
  if(n)toast('Выделение на карте снято','ok');
  return n;
}
window.addEventListener('keydown',e=>{
  if(e.key!=='Escape'||e.repeat)return;
  if(_mapEscBusy())return;
  setTimeout(clearMapSelections,0);
},true);

// ── «Магнит»: привязка точек к вершинам и линиям при рисовании ─────────────
// Работает в рисовании KML (линия/полигон), области «Рельефа»/«Затопления»,
// профиле высот и выделении объектов. Цель — вершины и точки видимых слоёв KML
// и уже поставленные точки своей фигуры (удобно замкнуть контур); если вершины
// рядом нет — ближайшая точка на линии. Alt — поставить точку без привязки.
const SNAP_PX = 12;
let _snapMk = null, _snapRaf = 0, _snapLast = null;
function _snapModeOn(){
  return !!((typeof _kdActive!=='undefined'&&_kdActive)||(typeof _demVertMode!=='undefined'&&_demVertMode&&_demDrawing)||
    (typeof _epActive!=='undefined'&&_epActive)||(typeof _ksActive!=='undefined'&&_ksActive)||
    (typeof MN!=='undefined'&&MN.mode&&MN.mode!=='idle')||(typeof FL!=='undefined'&&FL.axisDraw));
}
function _snapOwnPts(){
  const a=[];
  [typeof _kdPts!=='undefined'&&_kdActive?_kdPts:null, typeof _demVerts!=='undefined'&&_demVertMode?_demVerts:null,
   typeof _epPts!=='undefined'&&_epActive?_epPts:null, typeof _ksPts!=='undefined'&&_ksActive?_ksPts:null,
   typeof MN!=='undefined'&&MN.mode?MN.pts:null]
    .forEach(arr=>{if(arr)arr.forEach(p=>{if(p&&p.lat!=null)a.push(p);});});
  return a;
}
// → {lat,lng,kind:'vertex'|'edge'} или null
function _snapFind(ll,px){
  if(!mapReady())return null;
  const T=map.latLngToContainerPoint(ll);
  let best=null,bd=px;
  const tryV=latlng=>{const p=map.latLngToContainerPoint(latlng);const d=Math.hypot(p.x-T.x,p.y-T.y);if(d<bd){bd=d;best={ll:latlng,kind:'vertex'};}};
  _snapOwnPts().forEach(tryV);
  const subs=[];
  for(const id in lGroups){
    const g=lGroups[id];if(!g||!map.hasLayer(g)||!g.eachLayer)continue;
    g.eachLayer(sub=>{
      if(sub.getLatLng){if(map.hasLayer(sub))tryV(sub.getLatLng());return;}
      if(!sub.getLatLngs||!sub.getBounds)return;
      const b=sub.getBounds();if(!b.isValid())return;
      const ne=map.latLngToContainerPoint(b.getNorthEast()),sw=map.latLngToContainerPoint(b.getSouthWest());
      if(T.x<sw.x-px||T.x>ne.x+px||T.y<ne.y-px||T.y>sw.y+px)return;   // далеко от объекта
      subs.push(sub);
    });
  }
  // кольца/линии: [[latlng…], …]
  const rings=sub=>{const r=[];const walk=a=>{if(!a.length)return;if(a[0]&&a[0].lat!=null){r.push(a);return;}a.forEach(walk);};walk(sub.getLatLngs());return r;};
  subs.forEach(sub=>rings(sub).forEach(r=>r.forEach(tryV)));
  if(best)return{lat:best.ll.lat,lng:best.ll.lng,kind:'vertex'};
  bd=px*0.8;let bp=null;
  subs.forEach(sub=>{
    const closed=sub instanceof L.Polygon;
    rings(sub).forEach(r0=>{
      const r=closed&&r0.length>2?r0.concat([r0[0]]):r0;
      const pts=r.map(x=>map.latLngToContainerPoint(x));
      for(let i=0;i<pts.length-1;i++){
        const A=pts[i],B=pts[i+1],dx=B.x-A.x,dy=B.y-A.y,l2=dx*dx+dy*dy;if(!l2)continue;
        const t=Math.max(0,Math.min(1,((T.x-A.x)*dx+(T.y-A.y)*dy)/l2)),d=Math.hypot(A.x+t*dx-T.x,A.y+t*dy-T.y);
        // точку на ребре считаем в координатах (не в пикселях) — без погрешности округления
        if(d<bd){bd=d;bp={lat:r[i].lat+t*(r[i+1].lat-r[i].lat),lng:r[i].lng+t*(r[i+1].lng-r[i].lng)};}
      }
    });
  });
  if(bp)return{lat:bp.lat,lng:bp.lng,kind:'edge'};
  return null;
}
// Точка с привязкой (для обработчиков кликов инструментов)
function mapSnapLL(ll,ev){
  const oe=ev&&(ev.originalEvent||ev);
  if(oe&&oe.altKey)return ll;
  const s=_snapFind(ll,SNAP_PX);
  return s?L.latLng(s.lat,s.lng):ll;
}
function _snapHide(){if(_snapMk){try{map.removeLayer(_snapMk);}catch(e){}_snapMk=null;}_snapLast=null;}
function _snapOnMove(e){
  if(!_snapModeOn()||(e.originalEvent&&e.originalEvent.altKey)){_snapHide();return;}
  const ll=e.latlng;
  if(_snapRaf)return;
  _snapRaf=requestAnimationFrame(()=>{
    _snapRaf=0;
    const s=_snapFind(ll,SNAP_PX);
    if(!s){_snapHide();return;}
    const opts=s.kind==='vertex'?{radius:7,color:'#db2777',weight:2.5,fillColor:'#fff',fillOpacity:1}:{radius:5,color:'#db2777',weight:2,fillColor:'#db2777',fillOpacity:.5};
    if(!_snapMk||_snapLast!==s.kind){_snapHide();_snapMk=L.circleMarker([s.lat,s.lng],{...opts,interactive:false,pane:'markerPane'}).addTo(map);}
    else _snapMk.setLatLng([s.lat,s.lng]);
    _snapLast=s.kind;
  });
}
function _snapInit(){
  if(!mapReady()||_snapInit.done)return;_snapInit.done=true;
  map.on('mousemove',_snapOnMove);
  map.on('mouseout',_snapHide);
  map.on('click',()=>setTimeout(()=>{if(!_snapModeOn())_snapHide();},0));
}
setTimeout(function _snapWait(){if(mapReady())_snapInit();else setTimeout(_snapWait,500);},500);
