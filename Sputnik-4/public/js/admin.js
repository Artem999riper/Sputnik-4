// ═══════════════════════════════════════════════════════════
// admin.js — панель администратора: онлайн-пользователи, права,
// пароль. Доступ: с ПК-сервера (localhost) авто, иначе по паролю.
// ═══════════════════════════════════════════════════════════

let _admCaps={}, _admPollTimer=null, _admTab='online';

// Точка входа (кнопка ⚙️)
async function openAdminPanel(){
  await loadMyCaps();
  if(!isAdminClient()){
    if(iAmLoopback){ // с ПК-сервера — авто-логин без пароля
      await _admLogin('');
    } else {
      return _admPasswordPrompt();
    }
  } else if(!adminToken()){
    // админ по loopback, но токена ещё нет — получим для действий с др. устройств не нужно,
    // но локальным действиям токен не требуется (loopback и так админ)
  }
  _admRender();
}

// Запрос пароля (не-loopback)
function _admPasswordPrompt(){
  showModal('🔒 Вход администратора',`
    <div style="font-size:12px;color:var(--tx2);margin-bottom:10px">Введите пароль администратора.</div>
    <div class="fg"><label>Пароль</label>
      <input id="adm-pw" type="password" autocomplete="current-password"
        onkeydown="if(event.key==='Enter')_admDoLogin()"></div>`,
    [{label:'Отмена',cls:'bs',fn:closeModal},{label:'Войти',cls:'bp',fn:_admDoLogin}]);
  setTimeout(()=>{const e=document.getElementById('adm-pw');if(e)e.focus();},60);
}
async function _admDoLogin(){
  const pw=(document.getElementById('adm-pw')||{}).value||'';
  const ok=await _admLogin(pw);
  if(ok){await loadMyCaps();closeModal();_admRender();}
}
async function _admLogin(password){
  try{
    const r=await fetch(`${API}/admin/login`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password})});
    if(!r.ok){const j=await r.json().catch(()=>({}));toast(j.error||'Ошибка входа','err');return false;}
    const j=await r.json();
    if(j.token)setAdminToken(j.token);
    iAmAdmin=true;
    return true;
  }catch(e){toast('Ошибка сети','err');return false;}
}

// Основная панель с вкладками
function _admRender(){
  showModal('⚙️ Администрирование',`
    <div style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:10px;border-bottom:1.5px solid var(--bd);padding-bottom:8px">
      <button class="btn bs bsm" id="adm-t-online"  onclick="_admSwitch('online')">👥 Онлайн</button>
      <button class="btn bs bsm" id="adm-t-usage" onclick="_admSwitch('usage')">📈 Активность</button>
      <button class="btn bs bsm" id="adm-t-rights"  onclick="_admSwitch('rights')">🔑 Права</button>
      <button class="btn bs bsm" id="adm-t-tabs"    onclick="_admSwitch('tabs')">🗂 Вкладки</button>
      <button class="btn bs bsm" id="adm-t-settings" onclick="_admSwitch('settings')">⚙️ Настройки</button>
      <button class="btn bs bsm" id="adm-t-update" onclick="_admSwitch('update')">🔄 Обновление</button>
      <button class="btn bs bsm" id="adm-t-db" onclick="_admSwitch('db')">🩺 Проверка базы</button>
      <button class="btn bs bsm" id="adm-t-dbinfo" onclick="_admSwitch('dbinfo')">🗄 Состав базы</button>
      <button class="btn bs bsm" id="adm-t-backups" onclick="_admSwitch('backups')">💾 Резервные копии</button>
      <button class="btn bs bsm" id="adm-t-errors" onclick="_admSwitch('errors')">🐞 Ошибки</button>
    </div>
    <div id="adm-body" style="min-height:260px"></div>`,
    [{label:'Закрыть',cls:'bs',fn:()=>{_admStopPoll();closeModal();}}]);
  _admSwitch(_admTab||'online');
}
function _admSwitch(tab){
  _admTab=tab;
  ['online','usage','rights','tabs','settings','update','db','dbinfo','backups','errors'].forEach(t=>{
    const b=document.getElementById('adm-t-'+t);
    if(b)b.className='btn '+(t===tab?'bp':'bs')+' bsm';
  });
  _admStopPoll();
  if(tab==='online'){_admRenderOnline();_admPollTimer=setInterval(()=>{if(document.getElementById('adm-online-list'))_admRenderOnline();else _admStopPoll();},8000);}
  else if(tab==='usage')_admRenderUsage();
  else if(tab==='rights')_admRenderRights();
  else if(tab==='tabs')_admRenderTabs();
  else if(tab==='update')_admRenderUpdate();
  else if(tab==='db')_admRenderDb();
  else if(tab==='dbinfo')_admRenderDbInfo();
  else if(tab==='backups')_admRenderBackups();
  else if(tab==='errors')_admRenderErrors();
  else _admRenderSettings();
}
function _admStopPoll(){if(_admPollTimer){clearInterval(_admPollTimer);_admPollTimer=null;}}
// вызывается из SSE presence-события
function onPresenceEvent(){ if(_admTab==='online'&&document.getElementById('adm-online-list'))_admRenderOnline(); }

async function _admRenderOnline(){
  const box=document.getElementById('adm-body');if(!box)return;
  let list=[],blocks=[],live=null;try{const r=await fetch(`${API}/presence`);if(r.ok)list=await r.json();}catch(e){}
  try{const r=await fetch(`${API}/admin/usage/live`);if(r.ok)live=await r.json();}catch(e){}
  try{const r=await fetch(`${API}/admin/blocks`);if(r.ok)blocks=await r.json();}catch(e){}
  if(_admTab!=='online'||!document.getElementById('adm-body'))return;   // пока грузилось, переключились на другую вкладку
  _admOnline=list;
  const fmtSince=t=>{const s=Math.max(0,Math.floor((Date.now()-t)/60000));return s<1?'только что':s<60?s+' мин':Math.floor(s/60)+' ч '+(s%60)+' мин';};
  const staleN=list.filter(p=>p.stale).length;
  box.innerHTML=`<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">
      <div style="font-size:11px;color:var(--tx3);flex:1">Сейчас в программе: <b style="color:var(--acc)">${list.length}</b>${live?` · сервер: процессор <b style="color:${live.server.cpu>85?'#dc2626':live.server.cpu>60?'#d97706':'var(--grn)'}">${live.server.cpu}%</b> (Спутник ${live.server.nodeCpu}%), память ${live.server.memUsedPct}% из ${live.server.memTotalGb} ГБ${live.jobs&&live.jobs.length?` · идёт выгрузка: ${live.jobs.map(j=>esc((j.user_name||'?')+' — '+(j.pct||0)+'%')).join(', ')}`:''}`:''}</div>
      <button class="btn bs bsm" onclick="_admReloadAll()" title="Разослать команду обновить страницу всем на новой версии">🔄 Обновить у всех</button>
    </div>
    ${staleN?`<div style="font-size:10px;color:#b45309;background:#fef3c7;border-radius:var(--rs);padding:5px 8px;margin-bottom:6px;line-height:1.4">
      ⚠️ ${staleN} чел. на старой версии страницы — попросите их обновить (F5), чтобы появились имена и права.</div>`:''}
    <div id="adm-online-list" style="max-height:300px;overflow-y:auto">
    ${list.length?list.map(p=>{
      const dot=p.stale?'#f59e0b':'#22c55e';
      const nm=p.stale?(p.local?'❓ Старая вкладка на этом компьютере (сервере) — обновите её (F5)':p.guess?`❓ Старая вкладка — вероятно ${p.guess} (тот же компьютер), F5`:'❓ Старая версия страницы — обновить (F5)'):(p.name||'(без имени)');
      return `<div style="display:flex;align-items:center;gap:8px;padding:6px 8px;border-bottom:1px solid var(--bd);font-size:12px">
      <span style="width:8px;height:8px;border-radius:50%;background:${dot};flex-shrink:0"></span>
      <span style="font-weight:600;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;${p.stale?'color:#b45309':''}">${esc(nm)}</span>
      <span style="font-size:10px;color:var(--tx3);white-space:nowrap">${esc(p.ip||'')}</span>
      ${(()=>{const u=live&&live.users.find(x=>x.name===p.name);if(!u)return '<span style="font-size:10px;color:var(--tx3);min-width:150px;flex-shrink:0;text-align:right">—</span>';
        // первые ~3 минуты после входа — загрузка карты и данных, это не нагрузка
        const warm=(u.span||0)<3, hot=!warm&&(u.kbpm>2048||u.cpuMsPm>20000);
        return `<span style="font-size:10px;white-space:nowrap;min-width:150px;flex-shrink:0;text-align:right;color:${hot?'#dc2626':'var(--tx2)'}" title="${warm?'Только что вошёл или перезагрузил страницу — идёт первая загрузка карты и данных. ':''}За последние минуты: запросов в минуту, трафик в минуту${u.last?'. Последнее действие: '+escAttr(u.last):''}">${warm?'загрузка… · ':''}${u.rpm} запр/мин · ${u.kbpm>=1024?(u.kbpm/1024).toFixed(1)+' МБ':u.kbpm+' КБ'}/мин</span>`;})()}
      <span style="font-size:10px;color:var(--tx3);white-space:nowrap;flex-shrink:0" title="Вкладок: ${p.tabs}">${p.tabs>1?'🗔×'+p.tabs+' · ':''}${fmtSince(p.connectedAt)}</span>
      ${p.clientId===CLIENT_ID?'<span style="font-size:10px;color:var(--acc);white-space:nowrap">это вы</span>'
        :`<button class="btn bs bxs" style="color:#dc2626;white-space:nowrap" onclick="_admKickMenu(event,${jsq(p.clientId)})" title="Отключить от сервера">⏏ Отключить</button>`}
    </div>`;}).join(''):'<div style="padding:16px;text-align:center;color:var(--tx3);font-size:12px">Никого нет</div>'}
    </div>
    ${blocks.length?`<div style="margin-top:10px;font-size:11px;font-weight:700;color:#b91c1c">🚫 Доступ закрыт (${blocks.length})</div>
      ${blocks.map(b=>`<div style="display:flex;align-items:center;gap:8px;padding:5px 8px;border-bottom:1px solid var(--bd);font-size:12px">
        <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><b>${esc(b.label||b.name||'?')}</b>${b.msg?` <span style="color:var(--tx3)">— ${esc(b.msg)}</span>`:''}</span>
        <span style="font-size:10px;color:var(--tx3);white-space:nowrap">${b.until?'до '+new Date(b.until).toLocaleString('ru',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'до разблокировки'}</span>
        <button class="btn bs bxs" onclick="_admUnblock(${Number(b.at)})">Разблокировать</button></div>`).join('')}`:''}`;
}
// ── отключить человека ─────────────────────────────────────
let _admOnline=[];
function _admKickMenu(ev,cid){
  ev.stopPropagation();
  const p=_admOnline.find(x=>x.clientId===cid);if(!p)return;
  const who=p.name||(p.stale?'старая вкладка '+(p.ip||''):p.ip||'?');
  const anon=!p.name&&String(cid).startsWith('anon-');
  const go=minutes=>_admKick(p,minutes);
  const r=ev.currentTarget.getBoundingClientRect();
  window._ctxKeepUntil=Date.now()+300;
  showCtx(r.left,r.bottom+2,[
    {i:'⏏',l:`<b>${esc(who)}</b>`,html:true,f:null},{sep:true},
    {i:'⏏',l:'Отключить (может сразу войти снова)',f:()=>go(0)},
    ...(anon?[]:[
      {i:'⏱',l:'Отключить и закрыть доступ на 15 мин',f:()=>go(15)},
      {i:'⏱',l:'… на 1 час',f:()=>go(60)},
      {i:'⏱',l:'… до конца дня',f:()=>{const e=new Date();e.setHours(23,59,0,0);go(Math.max(1,Math.round((e-Date.now())/60000)));}},
      {i:'🚫',l:'Отключить и закрыть доступ до разблокировки',cls:'dan',f:()=>go(-1)},
    ]),
  ]);
}
async function _admKick(p,minutes){
  const who=p.name||p.ip||'';
  const msg=prompt(`Сообщение для «${who}» (необязательно), например «Идёт обновление сервера»:`,'');
  if(msg===null)return;
  try{
    const r=await fetch(`${API}/admin/kick`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({clientId:p.clientId,name:p.name||'',ip:p.ip||'',minutes,msg})});
    const j=await r.json().catch(()=>({}));
    if(!r.ok){toast(j.error||'Ошибка','err');return;}
    toast(`«${who}» отключён${j.blocked?' — доступ закрыт':''}`,'ok');
    setTimeout(_admRenderOnline,600);
  }catch(e){toast('Ошибка сети','err');}
}
async function _admUnblock(at){
  try{const r=await fetch(`${API}/admin/unblock`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({at})});if(r.ok)toast('Доступ открыт','ok');}catch(e){}
  _admRenderOnline();
}
async function _admReloadAll(){
  const ok=await confirmDlg('Разослать команду обновить страницу всем подключённым? У людей на актуальной версии страница перезагрузится через 1–2 сек.',{okLabel:'Обновить у всех',danger:false});
  if(!ok)return;
  try{const r=await fetch(`${API}/admin/reload`,{method:'POST'});if(r.ok)toast('Команда отправлена','ok');}catch(e){toast('Ошибка','err');}
}

async function _admRenderRights(){
  const box=document.getElementById('adm-body');if(!box)return;
  box.innerHTML=typeof skel==='function'?skel(4):'⏳ Загрузка…';
  let data={caps:{},clients:[]};
  try{const r=await fetch(`${API}/admin/clients`);if(r.ok)data=await r.json();else{const j=await r.json().catch(()=>({}));box.innerHTML='<div style="color:#ef4444;font-size:12px;padding:10px">'+esc(j.error||'Нет доступа')+'</div>';return;}}catch(e){box.innerHTML='<div style="color:#ef4444;padding:10px">Ошибка сети</div>';return;}
  _admCaps=data.caps;
  const capKeys=Object.keys(data.caps);
  const fmtSeen=s=>{if(!s)return '';const d=new Date(s.replace(' ','T')+'Z');return d.toLocaleString('ru',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});};
  box.innerHTML=`
    <div style="font-size:10px;color:var(--tx3);margin-bottom:8px;line-height:1.5">
      Права привязаны к <b>имени человека</b> и сохраняются после перезапуска сервера и смены браузера.
      Снятая галочка = <b>запрет</b>. У «Переключение слоёв для всех» снятая = слои переключаются только
      у него, не влияя на других. Пусто = полный доступ. <b>«По разделам»</b> — отдельно создание / правку / удаление
      в каждом разделе (👁 — только просмотр). С компьютера-сервера ограничения не действуют.
    </div>
    <div style="display:flex;gap:6px;align-items:center;margin-bottom:8px">
      <button class="btn bs bsm" onclick="_admAddPerson(event)">＋ Задать права человеку…</button>
      <span style="font-size:10px;color:var(--tx3)">— например, тому, кто ещё не заходил в программу</span></div>
    <div style="max-height:330px;overflow-y:auto">
    ${data.clients.length?data.clients.map((c,i)=>{
      const key=escAttr(c.key);
      return `<div style="border:1.5px solid var(--bd);border-radius:var(--rs);padding:8px 10px;margin-bottom:8px" data-key="${key}">
        <div style="display:flex;align-items:center;gap:6px;margin-bottom:6px">
          ${c.online?'<span style="width:8px;height:8px;border-radius:50%;background:#22c55e"></span>':'<span style="width:8px;height:8px;border-radius:50%;background:var(--bd)"></span>'}
          <span style="font-weight:700;font-size:12px;flex:1">${esc(c.name||'(без имени)')}</span>
          ${c.devices>1?`<span style="font-size:9px;color:var(--tx3)" title="Устройств/браузеров">💻×${c.devices}</span>`:''}
          <span style="font-size:9px;color:var(--tx3)">${c.online?'онлайн':('был '+fmtSeen(c.last_seen))}</span>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:8px">
          ${capKeys.map(k=>`<label style="display:flex;align-items:center;gap:4px;font-size:10.5px;cursor:pointer">
            <input type="checkbox" class="adm-cap" data-key="${key}" data-cap="${k}" ${c.caps&&c.caps[k]===false?'':'checked'}
              onchange="_admSaveRow('${key}',${jsq(c.name||'')})"> ${esc(data.caps[k])}
          </label>`).join('')}
        </div>
        ${data.sections?(()=>{
          const secs=Object.keys(data.sections),acts=Object.keys(data.acts||{});
          const denied=secs.reduce((n,sc)=>n+acts.filter(a=>c.caps&&c.caps[sc+'.'+a]===false).length,0);
          return `<details style="margin-top:6px"${denied?' open':''}><summary style="font-size:10.5px;cursor:pointer;color:var(--acc);font-weight:700">По разделам${denied?` — запретов: ${denied}`:''}</summary>
          <table style="border-collapse:collapse;font-size:10.5px;margin-top:4px;width:100%">
            <tr><th style="text-align:left;padding:2px 6px;color:var(--tx3)">Раздел</th>${acts.map(a=>`<th style="padding:2px 6px;color:var(--tx3)">${esc(data.acts[a])}</th>`).join('')}
              <th style="padding:2px 6px;color:var(--tx3)">только просмотр</th></tr>
            ${secs.map(sc=>`<tr style="border-top:1px solid var(--bd)"><td style="padding:2px 6px">${esc(data.sections[sc])}</td>
              ${acts.map(a=>`<td style="text-align:center"><input type="checkbox" class="adm-cap" data-key="${key}" data-cap="${sc}.${a}" ${c.caps&&c.caps[sc+'.'+a]===false?'':'checked'}
                onchange="_admSaveRow('${key}',${jsq(c.name||'')})" style="width:auto;margin:0"></td>`).join('')}
              <td style="text-align:center"><button class="btn bs bxs" title="Запретить создание, правку и удаление" onclick="document.querySelectorAll('.adm-cap[data-key=&quot;${key}&quot;][data-cap^=&quot;${sc}.&quot;]').forEach(x=>x.checked=false);_admSaveRow('${key}',${jsq(c.name||'')})">👁</button></td></tr>`).join('')}
          </table></details>`;})():''}
      </div>`;
    }).join(''):'<div style="padding:16px;text-align:center;color:var(--tx3);font-size:12px">Пользователи ещё не заходили</div>'}
    </div>`;
}
// Выбрать человека из сотрудников (или ввести имя) и создать для него запись прав
async function _admAddPerson(ev){
  // положение кнопки — до await: после него браузер уже обнулил event.currentTarget
  const r=(ev.currentTarget||ev.target).getBoundingClientRect();
  let ws=[];try{ws=await fetch(`${API}/pgk/workers`).then(r=>r.json());}catch(e){}
  _searchPick({x:r.left,y:r.bottom+4,title:'Кому задать права',items:ws.map(w=>({v:w.name,l:w.name,sub:w.role||''})),current:null,addLabel:'имя',onPick:async name=>{
    if(!name)return;
    // запись прав создаётся, когда есть хоть один запрет — по умолчанию запрещаем удаление, дальше настраивается галочками
    await fetch(`${API}/admin/acl`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,caps:{delete:false}})});
    toast(`Добавлен «${name}» (удаление запрещено — настройте галочками)`,'ok');
    _admRenderRights();
  }});
}
async function _admSaveRow(key,name){
  const caps={};
  document.querySelectorAll('.adm-cap[data-key="'+key+'"]').forEach(cb=>{caps[cb.dataset.cap]=cb.checked;});
  try{
    const r=await fetch(`${API}/admin/acl`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,caps})});
    if(r.ok)toast('Права сохранены','ok');
  }catch(e){toast('Ошибка сохранения','err');}
}

// Управление видимостью вкладок навигации (глобально для всех пользователей)
const _ADM_TABS=[
  {v:'dash',label:'📊 Дашборд'},
  {v:'workers',label:'👷 Сотрудники'},
  {v:'machinery',label:'🚛 Техника'},
  {v:'equipment',label:'🔩 Оборудование'},
  {v:'materials',label:'📦 Материалы'},
  {v:'gruz',label:'🚚 Груз'},
  {v:'gtasks',label:'📋 Задачи'},
  {v:'smg',label:'📅 СМГ'},
  {v:'mto',label:'🛠 МТО'},
  {v:'conv',label:'🧭 Пересчёт'},
  {v:'hydro',label:'💧 Гидрология'},
  {v:'brigades',label:'👥 Бригады'},
];
async function _admRenderTabs(){
  const box=document.getElementById('adm-body');if(!box)return;
  box.innerHTML=typeof skel==='function'?skel(4):'⏳ Загрузка…';
  let hidden=[];
  try{const r=await fetch(`${API}/ui-config`);if(r.ok){const d=await r.json();hidden=Array.isArray(d&&d.hiddenTabs)?d.hiddenTabs:[];}}catch(e){}
  box.innerHTML=`
    <div style="font-size:10px;color:var(--tx3);margin-bottom:10px;line-height:1.5">
      Снятая галочка = вкладка <b>скрыта у всех</b> пользователей. Вкладка «🗺 Карта» скрыть нельзя.
      Изменения применяются сразу на всех подключённых устройствах.
    </div>
    <div style="max-height:320px;overflow-y:auto;display:flex;flex-direction:column;gap:4px">
    ${_ADM_TABS.map(t=>`<label style="display:flex;align-items:center;gap:8px;font-size:12.5px;cursor:pointer;padding:6px 8px;border:1px solid var(--bd);border-radius:var(--rs)">
      <input type="checkbox" class="adm-tab-cb" data-v="${escAttr(t.v)}" ${hidden.indexOf(t.v)>=0?'':'checked'} onchange="_admSaveTabs()">
      <span>${t.label}</span>
    </label>`).join('')}
    </div>`;
}
async function _admSaveTabs(){
  const hidden=[];
  document.querySelectorAll('.adm-tab-cb').forEach(cb=>{ if(!cb.checked)hidden.push(cb.dataset.v); });
  try{
    const r=await fetch(`${API}/admin/ui-config`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({hiddenTabs:hidden})});
    if(!r.ok){const j=await r.json().catch(()=>({}));toast(j.error||'Ошибка','err');return;}
    toast('Настройки вкладок сохранены','ok');
    // Применяем локально сразу (SSE догонит остальных)
    if(typeof HIDDEN_TABS!=='undefined')HIDDEN_TABS=hidden;
    if(typeof applyHiddenTabs==='function')applyHiddenTabs();
  }catch(e){toast('Ошибка сети','err');}
}

// ── Версия и обновление программы ─────────────────────────
async function _admRenderUpdate(){
  const box=document.getElementById('adm-body');if(!box)return;
  box.innerHTML=typeof skel==='function'?skel(4):'⏳ Загрузка…';
  const v=await _verFetch()||{};
  let snaps=[];try{snaps=await fetch(`${API}/admin/update/snapshots`).then(r=>r.json());}catch(e){}
  const row=(k,val)=>`<div style="color:var(--tx3)">${k}</div><div>${val}</div>`;
  box.innerHTML=`
    <div style="display:grid;grid-template-columns:150px 1fr;gap:4px 10px;font-size:12px;margin-bottom:12px">
      ${row('Версия','<b>'+esc(v.version||'?')+'</b>')}
      ${row('Сборка',esc(v.commit?(v.commit+(v.branch?' ('+v.branch+')':'')):(v.serverBuild||'—')))}
      ${row('Сервер запущен',v.startedAt?new Date(v.startedAt).toLocaleString('ru-RU'):'—')}
      ${row('Node.js',esc(v.node||''))}
      ${row('Состояние',v.needRestart?'<b style="color:#b45309">⚠️ код обновлён — нужен перезапуск</b>':'<span style="color:#15803d">✅ актуально</span>')}
    </div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px">
      <button class="btn ${v.needRestart?'bp':'bs'} bsm" onclick="verRestart()" ${v.canRestart?'':'disabled title="Сервер запущен не через start.bat"'}>🔄 Перезапустить сервер</button>
      <button class="btn bs bsm" onclick="_admSelftest()" title="Автотесты на временной копии: рабочая база не затрагивается">🧪 Самопроверка</button>
    </div>
    <div id="adm-selftest" style="font-size:11px;margin:-6px 0 14px"></div>
    ${v.git?`<div style="font-size:12px;font-weight:700;margin-bottom:6px">Обновление из git</div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px">
      <button class="btn bs bsm" onclick="_admUpdCheck()">🔎 Проверить обновления</button>
      <button class="btn bs bsm" onclick="_admUpdGit()">⬇️ Обновить (git pull)</button>
    </div>
    <div id="adm-upd-git" style="font-size:11px;color:var(--tx2);margin-bottom:14px"></div>`:''}
    <div style="font-size:12px;font-weight:700;margin-bottom:6px">Обновление из архива (.zip)</div>
    <div style="font-size:10px;color:var(--tx3);margin-bottom:6px;line-height:1.5">
      Архив новой версии (например, «Download ZIP» с GitHub). База данных, бэкапы, фото и node_modules не затрагиваются.
      Перед обновлением автоматически делается бэкап базы и копия текущего кода — к ней можно откатиться.</div>
    <label class="btn bp bsm" style="cursor:pointer">📦 Выбрать архив и обновить<input type="file" accept=".zip" style="display:none" onchange="_admUpdZip(this)"></label>
    <div id="adm-upd-zip" style="font-size:11px;color:var(--tx2);margin:6px 0 14px"></div>
    <div style="font-size:12px;font-weight:700;margin-bottom:6px">Откат на сохранённую копию</div>
    ${snaps.length?`<div style="max-height:150px;overflow:auto;border:1.5px solid var(--bd);border-radius:var(--rs)">${snaps.map(s=>`
      <div style="display:flex;gap:8px;align-items:center;padding:4px 8px;border-bottom:1px solid var(--bd);font-size:11px">
        <span style="flex:1">${esc(s.name)}</span><span style="color:var(--tx3)">${(s.size/1048576).toFixed(1)} МБ</span>
        <button class="btn bs bxs" onclick="_admUpdRollback(${jsq(s.name)})">↩ Откатить</button></div>`).join('')}</div>`
      :'<div style="font-size:11px;color:var(--tx3)">Копий пока нет — они появятся при первом обновлении.</div>'}`;
}
async function _admSelftest(){
  const box=document.getElementById('adm-selftest');if(!box)return;
  box.innerHTML='⏳ Идёт самопроверка (до минуты)… Рабочая база не затрагивается.';
  try{
    const j=await fetch(`${API}/admin/selftest`,{method:'POST'}).then(r=>r.json());
    if(j.error){box.innerHTML='<span style="color:var(--red)">'+esc(j.error)+'</span>';return;}
    box.innerHTML=`${j.fail?'<b style="color:var(--red)">❌ Найдены проблемы</b>':'<b style="color:#15803d">✅ Всё в порядке</b>'} — пройдено ${j.pass}${j.fail?`, ошибок ${j.fail}`:''}${j.skip?`, пропущено ${j.skip}`:''} · ${j.seconds} с
      ${j.failed&&j.failed.length?`<div style="color:var(--red);margin-top:4px">${j.failed.map(f=>'• '+esc(f)).join('<br>')}</div>`:''}
      <details style="margin-top:4px"><summary style="cursor:pointer;color:var(--tx3)">подробный отчёт</summary><pre style="max-height:220px;overflow:auto;font-size:10px;background:var(--s2);padding:6px;border-radius:4px;white-space:pre-wrap">${esc(j.output||'')}</pre></details>`;
  }catch(e){box.textContent='Ошибка: '+e.message;}
}
async function _admUpdCheck(){
  const out=document.getElementById('adm-upd-git');if(out)out.textContent='⏳ Проверяю…';
  try{
    const j=await fetch(`${API}/admin/update/check`).then(r=>r.json());
    if(j.error){out.innerHTML='<span style="color:var(--red)">'+esc(j.error)+'</span>';return;}
    out.innerHTML=j.behind?`Доступно обновлений: <b>${j.behind}</b><br>${j.log.map(l=>'• '+esc(l)).join('<br>')}`:'✅ Установлена последняя версия';
  }catch(e){out.textContent='Ошибка: '+e.message;}
}
async function _admUpdResult(j,out){
  if(j.error){out.innerHTML='<span style="color:var(--red)">⚠️ '+esc(j.error)+'</span>';return;}
  out.innerHTML=`✅ Обновлено${j.files?` (${j.files} файлов)`:''}${j.npm?`, зависимости: ${esc(j.npm)}`:''}. Копия прежнего кода: ${esc(j.snapshot||'')}`;
  if(j.restarting)_verWaitBack();else toast('Перезапустите сервер (закройте окно и запустите start.bat)','warn');
}
async function _admUpdGit(){
  if(!await confirmDlg('Обновить программу из git и перезапустить сервер?'))return;
  const out=document.getElementById('adm-upd-git');if(out)out.textContent='⏳ Обновляю…';
  try{const r=await fetch(`${API}/admin/update/git`,{method:'POST'});_admUpdResult(await r.json(),out);}catch(e){out.textContent='Ошибка: '+e.message;}
}
async function _admUpdZip(input){
  const f=input.files[0];input.value='';if(!f)return;
  if(!await confirmDlg(`Обновить программу из архива «${f.name}» и перезапустить сервер?`))return;
  const out=document.getElementById('adm-upd-zip');if(out)out.textContent='⏳ Загружаю и устанавливаю…';
  const fd=new FormData();fd.append('file',f);
  try{const r=await fetch(`${API}/admin/update/zip`,{method:'POST',body:fd});_admUpdResult(await r.json(),out);}catch(e){out.textContent='Ошибка: '+e.message;}
}
async function _admUpdRollback(name){
  if(!await confirmDlg(`Откатить программу на копию «${name}» и перезапустить сервер?\n\nБаза данных не изменится.`))return;
  const out=document.getElementById('adm-upd-zip');if(out)out.textContent='⏳ Откатываю…';
  try{const r=await fetch(`${API}/admin/update/rollback`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name})});_admUpdResult(await r.json(),out);}catch(e){out.textContent='Ошибка: '+e.message;}
}
async function _admRenderSettings(){
  const box=document.getElementById('adm-body');if(!box)return;
  let def=null;try{def=(await fetch(`${API}/app-settings/default_basemap`).then(r=>r.json())).value;}catch(e){}
  if(_admTab!=='settings')return;
  const names=Object.keys(window._mapBaseLayers||{}),cur=(def&&def.name)||'🛰 Спутник';
  box.innerHTML=`
    <div style="font-size:12px;font-weight:700;margin-bottom:6px">🗺 Подложка карты по умолчанию</div>
    <div style="font-size:10px;color:var(--tx3);margin-bottom:8px;line-height:1.5">
      Включается у всех при открытии программы. Каждый может переключить у себя — его выбор запомнится, пока вы не смените подложку по умолчанию:
      после сохранения у всех при следующем открытии (или F5) включится эта.
    </div>
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:16px">
      <select id="adm-basemap" style="max-width:340px">${names.map(n=>`<option value="${escAttr(n)}" ${n===cur?'selected':''}>${esc(n)}</option>`).join('')}</select>
      <button class="btn bp bsm" onclick="_admSaveBasemap()">💾 Сохранить для всех</button>
    </div>
    <div style="font-size:12px;font-weight:700;margin-bottom:6px">Пароль администратора</div>
    <div style="font-size:10px;color:var(--tx3);margin-bottom:10px;line-height:1.5">
      Нужен, чтобы открывать эту панель с других устройств (не с ПК-сервера). С самого сервера доступ есть всегда.
    </div>
    <div class="fg" style="max-width:280px"><label>Новый пароль (мин. 4 символа)</label>
      <input id="adm-newpw" type="password" autocomplete="new-password"></div>
    <button class="btn bp bsm" style="margin-top:8px" onclick="_admSavePw()">💾 Сохранить пароль</button>`;
}
async function _admSaveBasemap(){
  const name=(document.getElementById('adm-basemap')||{}).value;if(!name)return;
  const r=await fetch(`${API}/app-settings/default_basemap`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({value:{name,v:Date.now()}})});
  if(!r.ok){toast('Не удалось сохранить','err');return;}
  try{localStorage.setItem('basemap',JSON.stringify({name,v:0}));}catch(e){}
  if(typeof _mapBaseSet==='function')_mapBaseSet(name);
  toast(`Подложка по умолчанию: ${name} — у остальных при следующем открытии`,'ok');
}
async function _admSavePw(){
  const pw=(document.getElementById('adm-newpw')||{}).value||'';
  if(pw.length<6){toast('Минимум 6 символов','err');return;}
  try{
    const r=await fetch(`${API}/admin/password`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:pw})});
    if(!r.ok){const j=await r.json().catch(()=>({}));toast(j.error||'Ошибка','err');return;}
    const j=await r.json();if(j.token)setAdminToken(j.token);
    toast('Пароль сохранён','ok');
    const e=document.getElementById('adm-newpw');if(e)e.value='';
  }catch(e){toast('Ошибка сети','err');}
}

// Косметика: прячем явные кнопки удаления у ограниченного (сервер всё равно enforce'ит)
function applyCapsToUI(){
  try{
    document.body.classList.toggle('cap-no-delete', typeof can==='function' && !can('delete'));
    const gear=document.getElementById('admin-btn');
    if(gear)gear.style.display=''; // кнопка видна всем; вход по паролю/loopback
  }catch(e){}
}


// ── 🩺 Проверка базы: целостность SQLite и битые ссылки (routes/health.js) ──
async function _admRenderDb(run){
  const b=document.getElementById('adm-body');if(!b)return;
  b.innerHTML='<div class="empty">⏳ Проверяю…</div>';
  let r;try{r=await fetch(`${API}/admin/dbcheck${run?'?run=1':''}`).then(x=>x.json());}catch(e){b.innerHTML='<div class="empty">Ошибка сети</div>';return;}
  if(r.error){b.innerHTML=`<div class="empty">${esc(r.error)}</div>`;return;}
  const n=(r.issues||[]).reduce((s,x)=>s+x.count,0);
  b.innerHTML=`<div class="adm-db">
    <div class="adm-db-hd ${r.integrity==='ok'&&!n?'ok':'bad'}">${r.integrity==='ok'&&!n?'✅ База в порядке':'⚠️ Есть проблемы'}
      <small>проверено ${r.at?new Date(r.at).toLocaleString('ru-RU'):''}</small>
      <button class="btn bs bxs" onclick="_admRenderDb(true)">🔄 Проверить сейчас</button></div>
    <div class="adm-db-row"><b>Целостность файла SQLite</b><span>${r.integrity==='ok'?'✅ в порядке':'❌ '+esc(r.integrity)}</span></div>
    ${r.integrity!=='ok'?'<div class="vl-hint">Файл базы повреждён: восстановите последнюю резервную копию (💾 Резервные копии) и сообщите разработчику.</div>':''}
    <div class="adm-db-sub">Битые ссылки ${n?`— ${n}`:''}</div>
    ${(r.issues||[]).length?(r.issues||[]).map(x=>`<div class="adm-db-row">
        <div style="flex:1"><b>${esc(x.label)}</b> — <b>${x.count}</b>${x.sample&&x.sample.length?`<div class="vl-hint">${x.sample.map(esc).join(', ')}${x.count>x.sample.length?'…':''}</div>`:''}
          <div class="vl-hint">${x.fix==='delete'?'Исправить: удалить эти записи (их родителя уже нет)':'Исправить: очистить ссылку (запись останется)'}</div></div>
        <button class="btn bs bxs" onclick="_admDbFix(['${x.key}'])">🛠 Исправить</button></div>`).join('')
      +`<button class="btn bp bsm" style="margin-top:8px" onclick="_admDbFix(null)">🛠 Исправить всё (${n})</button>`
      :'<div class="vl-hint">Битых ссылок нет.</div>'}
    <div class="vl-hint" style="margin-top:10px">Проверка идёт сама при каждом запуске сервера. Перед исправлением делается резервная копия базы.</div></div>`;
}
async function _admDbFix(keys){
  if(!await confirmDlg(keys?'Исправить эту проблему? Перед этим сохранится резервная копия базы.':'Исправить все найденные проблемы? Перед этим сохранится резервная копия базы.',{title:'🩺 Проверка базы',okLabel:'Исправить',danger:false}))return;
  const r=await fetch(`${API}/admin/dbcheck/fix`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({keys})}).then(x=>x.json()).catch(()=>({error:'Ошибка сети'}));
  if(r.error){toast(r.error,'err');return;}
  toast(`🛠 Исправлено записей: ${r.fixed} · копия: ${r.backup}`,'ok');
  _admRenderDb();
  try{if(typeof loadAll==='function')loadAll();if(typeof loadPGK==='function')loadPGK();}catch(e){}
}

// ── 🐞 Журнал ошибок: сервер и браузеры пользователей ──
const _ADME={source:'',q:''};
async function _admRenderErrors(){
  const b=document.getElementById('adm-body');if(!b)return;
  const qs=new URLSearchParams();if(_ADME.source)qs.set('source',_ADME.source);if(_ADME.q)qs.set('q',_ADME.q);
  let r;try{r=await fetch(`${API}/admin/errors?${qs}`).then(x=>x.json());}catch(e){b.innerHTML='<div class="empty">Ошибка сети</div>';return;}
  if(r.error){b.innerHTML=`<div class="empty">${esc(r.error)}</div>`;return;}
  const rows=r.rows||[];_ADME.rows=rows;
  b.innerHTML=`<div class="adm-err">
    <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-bottom:8px">
      <select onchange="_ADME.source=this.value;_admRenderErrors()" style="width:auto"><option value="">Все</option><option value="server" ${_ADME.source==='server'?'selected':''}>🖥 Сервер</option><option value="client" ${_ADME.source==='client'?'selected':''}>🌐 Браузеры</option></select>
      <input type="search" placeholder="🔍 текст, пользователь, адрес…" value="${escAttr(_ADME.q)}" onchange="_ADME.q=this.value;_admRenderErrors()" style="flex:1;min-width:150px">
      <span style="font-size:11px;color:var(--tx3)">за сутки: <b>${r.last24}</b></span>
      <button class="btn bs bxs" onclick="_admRenderErrors()">🔄</button>
      ${rows.length?'<button class="btn bs bxs" onclick="_admErrCopy()" title="Скопировать все показанные ошибки текстом">📋 Копировать все</button><button class="btn bd bxs" onclick="_admErrClear()">🗑 Очистить</button>':''}
    </div>
    ${rows.length?rows.map((e,i)=>`<div class="adm-err-row" onclick="if(!String(getSelection()))this.classList.toggle('open')">
      <div class="adm-err-hd"><span>${e.source==='server'?'🖥':'🌐'}</span><b>${esc(e.message)}</b>${e.count>1?`<i>×${e.count}</i>`:''}
        <button class="btn bg bxs" onclick="event.stopPropagation();_admErrCopy(${i})" title="Скопировать текст ошибки">📋</button></div>
      <div class="adm-err-meta">${new Date(e.last_at||e.at).toLocaleString('ru-RU')}${e.user_name?' · 👤 '+esc(e.user_name):e.source==='client'?' · 👤 <i title="В этом браузере не введено имя">без имени</i>':''}${e.ip?' · 💻 '+esc(e.host?e.host+' ('+e.ip+')':e.ip):''}${e.url?' · '+esc(e.url):''}</div>
      ${e.stack?`<pre class="adm-err-st">${esc(e.stack)}</pre>`:''}</div>`).join(''):'<div class="empty">✅ Ошибок нет</div>'}
  </div>`;
}
async function _admErrClear(){
  if(!await confirmDlg('Очистить журнал ошибок?'))return;
  await fetch(`${API}/admin/errors`,{method:'DELETE'});_admRenderErrors();
}

// Админу при запуске: битые ссылки в базе и ошибки за сутки — значок на кнопке 🛡 и сообщение
async function admHealthBadge(){
  if(typeof isAdminClient!=='function'||!isAdminClient())return;
  let db={},er={};
  try{[db,er]=await Promise.all([fetch(`${API}/admin/dbcheck`).then(r=>r.json()),fetch(`${API}/admin/errors`).then(r=>r.json())]);}catch(e){return;}
  const issues=(db.issues||[]).reduce((s,x)=>s+x.count,0)+(db.integrity&&db.integrity!=='ok'?1:0), errs=er.last24||0;
  const btn=document.getElementById('admin-btn');if(!btn)return;
  let b=btn.querySelector('.adm-badge');
  if(issues||errs){if(!b){b=document.createElement('span');b.className='adm-badge';btn.appendChild(b);}b.textContent=issues?'!':errs;
    btn.title=`Администрирование${issues?` · в базе проблем: ${issues}`:''}${errs?` · ошибок за сутки: ${errs}`:''}`;}
  else if(b)b.remove();
  if(issues&&!admHealthBadge._told){admHealthBadge._told=true;
    toast(`🩺 В базе найдены проблемы (${issues}) — 🛡 Администрирование → «Проверка базы»`,'warn');}
}
setTimeout(()=>{admHealthBadge();setInterval(admHealthBadge,600000);},7000);

// текст ошибки (или всех показанных) — в буфер обмена, чтобы переслать разработчику
function _admErrText(e){
  return [`${e.source==='server'?'Сервер':'Браузер'} · ${new Date(e.last_at||e.at).toLocaleString('ru-RU')}${e.count>1?` · ×${e.count}`:''}${e.user_name?` · ${e.user_name}`:e.source==='client'?' · без имени':''}${e.ip?` · ${e.host?e.host+' ('+e.ip+')':e.ip}`:''}`,
    e.message, e.url?`Где: ${e.url}`:'', e.agent?`Браузер: ${e.agent}`:'', e.stack||''].filter(Boolean).join('\n');
}
async function _admErrCopy(i){
  const list=_ADME.rows||[]; const txt=(i==null?list:[list[i]]).filter(Boolean).map(_admErrText).join('\n\n────────\n\n');
  if(!txt)return;
  try{await navigator.clipboard.writeText(txt);toast(i==null?`📋 Скопировано ошибок: ${list.length}`:'📋 Текст ошибки скопирован','ok');}
  catch(e){ // без https буфер может быть недоступен — показать текст для ручного копирования
    showModal('📋 Текст ошибки',`<textarea style="width:min(680px,86vw);height:50vh;font-size:11px;font-family:monospace" onfocus="this.select()">${esc(txt)}</textarea>`,[{label:'Закрыть',cls:'bs',fn:()=>{closeModal();openAdminPanel().then(()=>_admSwitch('errors'));}}]);
    setTimeout(()=>{const t=document.querySelector('#mbd textarea');if(t){t.focus();t.select();}},50);
  }
}


// ── 🗄 Состав базы: таблицы по разделам, записи, место, папки, крупные слои (routes/dbinfo.js) ──
const _admMB = b => b == null ? '—' : b >= 1048576 ? (b / 1048576).toFixed(b >= 104857600 ? 0 : 1) + ' МБ' : b >= 1024 ? Math.round(b / 1024) + ' КБ' : b + ' Б';
let _admDbiOpen = new Set(), _admDbiData = null;
async function _admRenderDbInfo() {
  const b = document.getElementById('adm-body'); if (!b) return;
  b.innerHTML = '<div class="empty">⏳ Собираю…</div>';
  let r; try { r = await fetch(`${API}/admin/dbinfo`).then(x => x.json()); } catch (e) { b.innerHTML = '<div class="empty">Ошибка сети</div>'; return; }
  if (r.error) { b.innerHTML = `<div class="empty">${esc(r.error)}</div>`; return; }
  _admDbiData = r;
  const totalRows = r.tables.reduce((s, t) => s + t.rows, 0), maxB = Math.max(1, ...r.tables.map(t => t.bytes || 0));
  const dt = v => { if (!v) return ''; const d = new Date(String(v).length <= 10 ? v + 'T12:00:00' : v); return isNaN(d) ? esc(String(v).slice(0, 16)) : d.toLocaleDateString('ru-RU'); };
  const tblRow = t => `<div class="dbi-row" onclick="_admDbiToggle(${jsq(t.name)})">
      <div class="dbi-nm"><b>${esc(t.desc || t.name)}</b><small>${esc(t.name)}${t.last ? ' · изменено ' + dt(t.last) : ''}</small></div>
      <div class="dbi-n">${t.rows.toLocaleString('ru-RU')}<small>записей</small></div>
      <div class="dbi-b"><span>${t.bytes != null ? _admMB(t.bytes) : ''}</span>${t.bytes != null ? `<i style="width:${Math.max(2, Math.round(t.bytes / maxB * 100))}%"></i>` : ''}</div>
    </div><div class="dbi-more" id="dbi-${escAttr(t.name)}">${_admDbiOpen.has(t.name) ? '⏳' : ''}</div>`;
  const secs = r.sections.map(sec => {
    const ts = r.tables.filter(t => t.section === sec); if (!ts.length) return '';
    const n = ts.reduce((s, t) => s + t.rows, 0), bb = ts.reduce((s, t) => s + (t.bytes || 0), 0);
    // с записями — по месту (больше сверху), пустые — одной строкой
    const full = ts.filter(t => t.rows).sort((a, c) => (c.bytes || 0) - (a.bytes || 0) || c.rows - a.rows), zero = ts.filter(t => !t.rows);
    return `<div class="dbi-sec">${esc(sec)}<span>${n.toLocaleString('ru-RU')} записей${r.sizesExact ? ' · ' + _admMB(bb) : ''}</span></div>${full.map(tblRow).join('')}`
      + (zero.length ? `<div class="dbi-zero">Пока пусто: ${zero.map(t => `<span title="${escAttr(t.name)}" onclick="_admDbiToggle(${jsq(t.name)})">${esc(t.desc || t.name)}</span>`).join(' · ')}</div>${zero.map(t => `<div class="dbi-more" id="dbi-${escAttr(t.name)}"></div>`).join('')}` : '');
  }).join('');
  b.innerHTML = `<div class="dbi">
    <div class="dbi-cards">
      <div class="dbi-card"><b>${_admMB(r.file.bytes + r.file.wal)}</b><span>файл базы survey.db${r.file.wal ? ` (в т. ч. журнал WAL ${_admMB(r.file.wal)})` : ''}</span></div>
      <div class="dbi-card"><b>${r.tables.length}</b><span>таблиц, ${totalRows.toLocaleString('ru-RU')} записей</span></div>
      ${r.folders.map(f => `<div class="dbi-card"><b>${f.exists ? _admMB(f.bytes) : '—'}</b><span>${esc(f.name)}${f.exists ? `, файлов ${f.files.toLocaleString('ru-RU')}` : ' — нет папки'}</span></div>`).join('')}
    </div>
    <div class="vl-hint" style="margin:6px 0">Всё, кроме фото, резервных копий и выгрузок, хранится в одном файле <b>survey.db</b> (${esc(r.file.path)}). Щелчок по таблице — её поля и последние записи. Только просмотр, ничего не меняется.</div>
    ${r.layers.length ? `<div class="dbi-sec">Крупнейшие слои карты<span>геометрия хранится в базе</span></div>
      ${r.layers.map(l => `<div class="dbi-row nohover"><div class="dbi-nm"><b>${esc(l.name)}</b><small>${esc(l.kind)}</small></div><div class="dbi-n"></div><div class="dbi-b"><span>${_admMB(l.bytes)}</span><i style="width:${Math.max(2, Math.round(l.bytes / Math.max(1, r.layers[0].bytes) * 100))}%"></i></div></div>`).join('')}` : ''}
    ${secs}
    ${r.sizesExact ? '' : '<div class="vl-hint">Размер по таблицам недоступен в этой сборке SQLite — показано число записей.</div>'}
  </div>`;
  _admDbiOpen.forEach(n => _admDbiLoad(n));
}
function _admDbiToggle(n) { if (_admDbiOpen.has(n)) { _admDbiOpen.delete(n); const e = document.getElementById('dbi-' + n); if (e) e.innerHTML = ''; } else { _admDbiOpen.add(n); _admDbiLoad(n); } }
async function _admDbiLoad(n) {
  const e = document.getElementById('dbi-' + n); if (!e) return;
  e.innerHTML = '<div class="vl-hint">⏳</div>';
  let r; try { r = await fetch(`${API}/admin/dbinfo/${encodeURIComponent(n)}`).then(x => x.json()); } catch (x) { e.innerHTML = '<div class="vl-hint">Ошибка сети</div>'; return; }
  if (r.error) { e.innerHTML = `<div class="vl-hint">${esc(r.error)}</div>`; return; }
  const cell = v => v == null ? '<span style="color:var(--tx3)">—</span>' : esc(String(v));
  e.innerHTML = `<div class="dbi-cols"><b>Поля (${r.cols.length}):</b> ${r.cols.map(c => `<code>${esc(c.name)}</code>${c.pk ? '🔑' : ''}<small>${esc(c.type.toLowerCase())}</small>`).join(' ')}</div>
    ${r.rows.length ? `<div class="dbi-tbl"><table><tr>${r.cols.map(c => `<th>${esc(c.name)}</th>`).join('')}</tr>${r.rows.map(x => `<tr>${r.cols.map(c => `<td>${cell(x[c.name])}</td>`).join('')}</tr>`).join('')}</table></div><div class="vl-hint">Последние ${r.rows.length} записи (длинные значения обрезаны).</div>` : '<div class="vl-hint">Записей нет.</div>'}`;
}

// ── 💾 Резервные копии: все копии, место, удаление ─────────────────
const _bkSz=b=>b>=1073741824?(b/1073741824).toFixed(2)+' ГБ':b>=1048576?(b/1048576).toFixed(1)+' МБ':Math.max(1,Math.round(b/1024))+' КБ';
const _BK_KIND={auto:'авто',manual:'вручную',other:'прочая'};
async function _admRenderBackups(){
  const box=document.getElementById('adm-body');if(!box)return;
  box.innerHTML=typeof skel==='function'?skel(5):'⏳';
  let d;try{const r=await fetch(`${API}/admin/backups`);d=await r.json();if(!r.ok)throw new Error(d.error||r.status);}
  catch(e){box.innerHTML=`<div style="color:#ef4444;padding:10px;font-size:12px">${esc(e.message)}</div>`;return;}
  if(_admTab!=='backups')return;
  const it=d.items||[];
  box.innerHTML=`
    <div style="font-size:11px;color:var(--tx2);margin-bottom:8px;line-height:1.5">
      Копий: <b>${it.length}</b> · занимают <b>${_bkSz(d.total||0)}</b>${d.free!=null?` · свободно на диске ${_bkSz(d.free)}`:''}<br>
      <span style="color:var(--tx3)">Папка: ${esc(d.dir||'')}. Самую свежую копию удалить нельзя. Автокопии и так удаляются по очереди — сколько хранить, задаётся в «💾 Резервные копии» на левой панели.</span></div>
    <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-bottom:8px;font-size:12px">
      Удалить старше <select id="bk-days">${[[7,'7 дней'],[14,'14 дней'],[30,'30 дней'],[60,'60 дней'],[90,'90 дней']].map(([v,t])=>`<option value="${v}" ${v===30?'selected':''}>${t}</option>`).join('')}</select>
      оставив не меньше <select id="bk-keep">${[3,5,10].map(v=>`<option value="${v}">${v}</option>`).join('')}</select> последних
      <button class="btn bd bsm" onclick="_admBkCleanup()">🧹 Удалить старые</button>
      <span id="bk-cl-hint" style="color:var(--tx3)"></span>
    </div>
    <div style="display:flex;gap:6px;align-items:center;margin-bottom:4px;font-size:11px">
      <label style="display:flex;gap:4px;align-items:center;cursor:pointer"><input type="checkbox" onchange="document.querySelectorAll('.bk-cb:not(:disabled)').forEach(c=>c.checked=this.checked);_admBkSel()"> все</label>
      <span style="flex:1"></span><span id="bk-sel" style="color:var(--tx3)"></span>
      <button class="btn bd bxs" id="bk-del" disabled onclick="_admBkDelete()">🗑 Удалить выбранные</button>
    </div>
    <div style="max-height:330px;overflow-y:auto;border:1px solid var(--bd);border-radius:var(--rs)">
    ${it.length?it.map((f,i)=>`<label style="display:flex;align-items:center;gap:8px;padding:5px 8px;border-bottom:1px solid var(--bd);font-size:12px;cursor:pointer">
        <input type="checkbox" class="bk-cb" value="${escAttr(f.name)}" data-size="${f.size}" ${i===0?'disabled title="Самая свежая — остаётся"':''} onchange="_admBkSel()">
        <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escAttr(f.name)}">${esc(f.name)}${i===0?' <b style="color:var(--grn)">· последняя</b>':''}</span>
        <span style="font-size:10px;color:var(--tx3);white-space:nowrap">${_BK_KIND[f.kind]||''}</span>
        <span style="font-size:11px;color:var(--tx2);white-space:nowrap">${new Date(f.date).toLocaleString('ru',{day:'2-digit',month:'2-digit',year:'2-digit',hour:'2-digit',minute:'2-digit'})}</span>
        <span style="font-size:11px;white-space:nowrap;width:64px;text-align:right">${_bkSz(f.size)}</span>
      </label>`).join(''):'<div style="padding:14px;text-align:center;color:var(--tx3);font-size:12px">Резервных копий нет</div>'}
    </div>`;
  const upd=()=>{const dd=+document.getElementById('bk-days').value,k=+document.getElementById('bk-keep').value;
    const v=it.slice(k).filter(f=>Date.parse(f.date)<Date.now()-dd*86400000);
    document.getElementById('bk-cl-hint').textContent=v.length?`— удалится ${v.length} шт., освободится ${_bkSz(v.reduce((a,f)=>a+f.size,0))}`:'— таких нет';};
  document.getElementById('bk-days').onchange=upd;document.getElementById('bk-keep').onchange=upd;upd();
}
function _admBkSel(){
  const c=[...document.querySelectorAll('.bk-cb:checked')];
  const b=document.getElementById('bk-del');if(b)b.disabled=!c.length;
  const s=document.getElementById('bk-sel');if(s)s.textContent=c.length?`выбрано ${c.length} · ${_bkSz(c.reduce((a,x)=>a+ +x.dataset.size,0))}`:'';
}
async function _admBkDelete(){
  const names=[...document.querySelectorAll('.bk-cb:checked')].map(c=>c.value);if(!names.length)return;
  if(!await confirmDlg(`Удалить резервные копии (${names.length})? Вернуть их будет нельзя.`))return;
  const r=await fetch(`${API}/admin/backups/delete`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({names})});
  const j=await r.json().catch(()=>({}));
  if(!r.ok){toast(j.error||'Ошибка','err');return;}
  toast(`🗑 Удалено копий: ${j.deleted}, освобождено ${_bkSz(j.freed||0)}${j.kept?' (самая свежая оставлена)':''}`,'ok');
  _admRenderBackups();
}
async function _admBkCleanup(){
  const days=+document.getElementById('bk-days').value,keep=+document.getElementById('bk-keep').value;
  if(!await confirmDlg(`Удалить резервные копии старше ${days} дней (не трогая ${keep} последних)?`))return;
  const r=await fetch(`${API}/admin/backups/cleanup`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({days,keep})});
  const j=await r.json().catch(()=>({}));
  if(!r.ok){toast(j.error||'Ошибка','err');return;}
  toast(`🧹 Удалено копий: ${j.deleted}, освобождено ${_bkSz(j.freed||0)}, осталось ${j.left}`,'ok');
  _admRenderBackups();
}

// ── 📈 Активность: кто какими функциями пользуется и какая от него нагрузка ──
let _admUsDays=7,_admUsBy='users',_admUsQ='';
const _usSz=b=>b>=1073741824?(b/1073741824).toFixed(2)+' ГБ':b>=1048576?(b/1048576).toFixed(1)+' МБ':Math.round(b/1024)+' КБ';
const _usTime=ms=>ms>=3600000?(ms/3600000).toFixed(1)+' ч':ms>=60000?Math.round(ms/60000)+' мин':(ms/1000).toFixed(1)+' с';
async function _admRenderUsage(){
  const box=document.getElementById('adm-body');if(!box)return;
  box.innerHTML=typeof skel==='function'?skel(5):'⏳';
  let d;try{const r=await fetch(`${API}/admin/usage?days=${_admUsDays}`);d=await r.json();if(!r.ok)throw new Error(d.error||r.status);}
  catch(e){box.innerHTML=`<div style="color:#ef4444;padding:10px">${esc(e.message)}</div>`;return;}
  if(_admTab!=='usage')return;
  const U=d.users||[],maxB=Math.max(1,...U.map(u=>u.bytes)),maxT=Math.max(1,...U.map(u=>u.ms+(u.jobSec||0)*1000));
  window._admUsData=d;
  if(_admUsBy==='features'){_admUsRenderFeatures(box,d);return;}
  box.innerHTML=`<div style="display:flex;gap:6px;align-items:center;margin-bottom:8px;flex-wrap:wrap;font-size:12px">
      ${[['users','👤 По людям'],['features','🧩 По функциям']].map(([v,t])=>`<button class="btn ${_admUsBy===v?'bp':'bs'} bxs" onclick="_admUsBy='${v}';_admRenderUsage()">${t}</button>`).join('')}
      <span style="width:8px"></span>Период ${[[1,'сегодня'],[7,'7 дней'],[30,'30 дней'],[90,'90 дней']].map(([v,t])=>`<button class="btn ${_admUsDays===v?'bp':'bs'} bxs" onclick="_admUsDays=${v};_admRenderUsage()">${t}</button>`).join('')}
      <span style="flex:1"></span><span style="color:var(--tx3)">всего: трафик ${_usSz(d.total.bytes)}, время сервера ${_usTime(d.total.ms)}</span></div>
    <div style="font-size:10.5px;color:var(--tx3);margin-bottom:6px">«Действия» — всё, кроме просмотра (правки, выгрузки, экспорт, отчёты…). Полоски — доля трафика и времени сервера. Щелчок по человеку — подробный профиль.</div>
    <div style="max-height:380px;overflow-y:auto;border:1px solid var(--bd);border-radius:var(--rs)">
    ${U.length?U.map(u=>`<div onclick="_admUsUser(${jsq(u.name)})" style="padding:7px 10px;border-bottom:1px solid var(--bd);cursor:pointer;font-size:12px" onmouseover="this.style.background='var(--s2)'" onmouseout="this.style.background=''">
      <div style="display:flex;gap:8px;align-items:baseline;flex-wrap:wrap"><b style="flex:1;min-width:140px">${esc(u.name)}</b>
        <span style="color:var(--tx2)">действий <b>${u.actions}</b></span>
        ${u.jobs?`<span style="color:var(--tx2)">выгрузок рельефа/подложки <b>${u.jobs}</b>${u.jobSec?` (${_usTime(u.jobSec*1000)} обработки)`:''}</span>`:''}
        ${u.online_min?`<span style="color:var(--tx3)">в программе ${_usTime(u.online_min*60000)}</span>`:''}</div>
      <div style="display:grid;grid-template-columns:60px 1fr 70px;gap:4px 8px;align-items:center;margin-top:4px;font-size:10.5px;color:var(--tx3)">
        <span>трафик</span><span style="height:6px;background:var(--s2);border-radius:3px"><i style="display:block;height:100%;width:${u.bytes/maxB*100}%;background:#3b82f6;border-radius:3px"></i></span><span style="text-align:right">${_usSz(u.bytes)}</span>
        <span>сервер</span><span style="height:6px;background:var(--s2);border-radius:3px"><i style="display:block;height:100%;width:${(u.ms+(u.jobSec||0)*1000)/maxT*100}%;background:#f59e0b;border-radius:3px"></i></span><span style="text-align:right">${_usTime(u.ms+(u.jobSec||0)*1000)}</span></div>
      ${u.top.length?`<div style="margin-top:3px;font-size:10.5px;color:var(--tx2)">${u.top.map(t=>`${esc(t.f)} — ${t.n}`).join(' · ')}</div>`:''}
    </div>`).join(''):'<div style="padding:16px;text-align:center;color:var(--tx3);font-size:12px">За этот период данных нет — учёт начинается с обновления программы</div>'}
    </div>`;
}
async function _admUsUser(name){
  const days=Math.max(_admUsDays,7);
  let d;try{const r=await fetch(`${API}/admin/usage/user?name=${encodeURIComponent(name)}&days=${days}`);d=await r.json();if(!r.ok)throw new Error(d.error);}catch(e){toast('Не удалось загрузить: '+e.message,'err');return;}
  const F=d.features||[],acts=F.filter(f=>!/^Просмотр/.test(f.feature)),view=F.find(f=>/^Просмотр/.test(f.feature));
  const maxN=Math.max(1,...acts.map(f=>f.n)),maxD=Math.max(1,...d.byDay.map(x=>x.actions));
  showModal(`📈 ${name} — за ${days} дн.`,`<div style="font-size:12px;min-width:min(560px,88vw)">
    <div style="font-weight:700;margin-bottom:4px">Чем пользовался</div>
    ${acts.length?`<div style="display:grid;grid-template-columns:minmax(150px,1.4fr) 1fr 44px 70px 70px;gap:3px 8px;align-items:center">
      <span style="color:var(--tx3);font-size:10px">функция</span><span></span><span style="color:var(--tx3);font-size:10px;text-align:right">раз</span><span style="color:var(--tx3);font-size:10px;text-align:right">трафик</span><span style="color:var(--tx3);font-size:10px;text-align:right">сервер</span>
      ${acts.map(f=>`<span title="последний раз ${esc(f.last)}">${esc(f.feature)}</span><span style="height:7px;background:var(--s2);border-radius:3px"><i style="display:block;height:100%;width:${f.n/maxN*100}%;background:var(--acc);border-radius:3px"></i></span>
        <b style="text-align:right">${f.n}</b><span style="text-align:right;color:var(--tx2)">${_usSz(f.bytes)}</span><span style="text-align:right;color:var(--tx2)">${_usTime(f.ms)}</span>`).join('')}</div>`:'<div style="color:var(--tx3)">Только просмотр</div>'}
    ${view?`<div style="color:var(--tx3);font-size:10.5px;margin-top:4px">Просмотр и обновление данных: ${view.n} запросов, ${_usSz(view.bytes)}, ${_usTime(view.ms)} работы сервера.</div>`:''}
    ${d.byDay.length>1?`<div style="font-weight:700;margin:10px 0 4px">По дням (действия)</div><div style="display:flex;gap:2px;align-items:flex-end;height:60px">${d.byDay.map(x=>`<div title="${esc(x.day)}: действий ${x.actions}, трафик ${_usSz(x.bytes)}" style="flex:1;background:var(--acc);opacity:.8;border-radius:2px 2px 0 0;height:${Math.max(2,x.actions/maxD*100)}%"></div>`).join('')}</div>
      <div style="display:flex;justify-content:space-between;font-size:10px;color:var(--tx3)"><span>${esc(d.byDay[0].day)}</span><span>${esc(d.byDay[d.byDay.length-1].day)}</span></div>`:''}
    ${d.jobs.length?`<div style="font-weight:700;margin:10px 0 4px">Выгрузки рельефа и подложки (${d.jobs.length})</div><div style="max-height:150px;overflow:auto">${d.jobs.map(j=>`<div style="display:flex;gap:8px;font-size:11px;padding:2px 0;border-bottom:1px solid var(--bd)"><span style="color:var(--tx3);white-space:nowrap">${esc(j.at)}</span><span style="flex:1">${esc(j.kind)}: ${esc(j.title||'')}</span><span style="white-space:nowrap">${j.status==='done'?'✅':j.status==='error'?'❌':'⏳'} ${j.sec!=null?_usTime(j.sec*1000):''}${j.size?' · '+_usSz(j.size):''}</span></div>`).join('')}</div>`:''}
    ${d.sessions.length?`<div style="font-weight:700;margin:10px 0 4px">Сеансы (последние)</div><div style="max-height:110px;overflow:auto;font-size:11px;color:var(--tx2)">${d.sessions.map(x=>`<div>${esc(x.started_at)} — ${esc(String(x.ended||'').slice(11,16))} · ${esc(x.ip||'')}</div>`).join('')}</div>`:''}
  </div>`,[{label:'Закрыть',cls:'bs',fn:()=>{closeModal();openAdminPanel();}}]);
}

// «По функциям»: каждая функция — сколько раз всего и кто сколько (поиск: «рельеф», «экспорт»…)
function _admUsRenderFeatures(box,d){
  const F=(d.features||[]).filter(f=>!_admUsQ||f.f.toLowerCase().includes(_admUsQ.toLowerCase()));
  const maxN=Math.max(1,...F.map(f=>f.n));
  box.innerHTML=`<div style="display:flex;gap:6px;align-items:center;margin-bottom:8px;flex-wrap:wrap;font-size:12px">
      ${[['users','👤 По людям'],['features','🧩 По функциям']].map(([v,t])=>`<button class="btn ${_admUsBy===v?'bp':'bs'} bxs" onclick="_admUsBy='${v}';_admRenderUsage()">${t}</button>`).join('')}
      <span style="width:8px"></span>Период ${[[1,'сегодня'],[7,'7 дней'],[30,'30 дней'],[90,'90 дней']].map(([v,t])=>`<button class="btn ${_admUsDays===v?'bp':'bs'} bxs" onclick="_admUsDays=${v};_admRenderUsage()">${t}</button>`).join('')}
      <input id="adm-us-q" type="search" placeholder="🔍 функция: рельеф, экспорт, отчёт…" value="${escAttr(_admUsQ)}" style="flex:1;min-width:160px;font-size:12px;padding:3px 8px"
        oninput="_admUsQ=this.value;_admUsRenderFeatures(document.getElementById('adm-body'),window._admUsData);const e=document.getElementById('adm-us-q');e.focus();e.setSelectionRange(e.value.length,e.value.length)"></div>
    <div style="max-height:400px;overflow-y:auto;border:1px solid var(--bd);border-radius:var(--rs)">
    ${F.length?F.map(f=>`<div style="padding:7px 10px;border-bottom:1px solid var(--bd);font-size:12px">
      <div style="display:grid;grid-template-columns:minmax(160px,1.3fr) 1fr 50px;gap:8px;align-items:center">
        <b>${esc(f.f)}</b><span style="height:7px;background:var(--s2);border-radius:3px"><i style="display:block;height:100%;width:${f.n/maxN*100}%;background:var(--acc);border-radius:3px"></i></span><b style="text-align:right">${f.n}</b></div>
      <div style="margin-top:3px;font-size:11px;color:var(--tx2);display:flex;flex-wrap:wrap;gap:4px 10px">${f.users.map(u=>`<a href="#" onclick="event.preventDefault();_admUsUser(${jsq(u.name)})" style="color:var(--tx2);text-decoration:none" title="Профиль">${esc(u.name)} — <b>${u.n}</b></a>`).join('')}</div>
    </div>`).join(''):`<div style="padding:16px;text-align:center;color:var(--tx3);font-size:12px">${_admUsQ?'Таких функций за этот период не было':'За этот период данных нет — учёт начинается с обновления программы'}</div>`}
    </div>`;
}
