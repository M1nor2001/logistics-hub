const google = { script: { run: { withSuccessHandler: function(cb) { return new Proxy({}, { get: function() { return function() { if(cb) cb([]); return this; }; } }); }, withFailureHandler: function() { return this; } } } };

let DB = [], cityCoords = {}, currentUserData = {}, currentVehicle = null;
let filterCat = "All", selectedUnit = "All", currentStatusFilter = null;
let selectedTractor = null, selectedTrailer = null, selectedTruck = null, repairVehicle = null;
let ALL_LOCATIONS = [], usersList = [], updateDataList = [], currentUpdateFilter = null;
let cachedLogs = [], cachedDeployHistory = [], cachedRepairHistory = [];
let map, markersLayer, routeLayer, singleRouteControl = null, currentFilter = 'Total';
let maintenanceActive = false;

window.addEventListener('load', () => {
    setTimeout(() => {
        const loader = document.getElementById('loader'); if (loader) loader.style.display = 'none';
        const login = document.getElementById('login-screen'); if (document.getElementById('app-screen').classList.contains('d-none') && login) login.classList.remove('d-none');
    }, 500); 
});

// === АВТОРИЗАЦІЯ ===
function handleLogin(e) {
    e.preventDefault(); 
    const b = document.querySelector('button[type="submit"]'); b.disabled = true; b.innerText = "ВХІД..."; 
    fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login: document.getElementById('username').value, password: document.getElementById('password').value }) })
    .then(r => r.json()).then(r => {
        if(r.error) { alert(r.message); b.disabled = false; b.innerText = "УВІЙТИ"; } 
        else {
            currentUserData = {login: document.getElementById('username').value, unit: r.unit, role: r.role, name: r.name};
            document.getElementById('userUnitDisplay').innerText = r.name || r.unit;
            const uf = document.getElementById('unitFilter');
            
            if(r.role === 'admin'){
                selectedUnit = "All"; if(uf) uf.disabled = false;
                document.getElementById('adminPanel').classList.remove('d-none'); document.getElementById('btnUserReport').classList.add('d-none');
                
                // ВАЖЛИВО: СПОВІЩЕННЯ ДЛЯ АДМІНА ПРО ЗАЯВКИ
                if (r.pendingUsers > 0 || r.pendingRecoveries > 0) {
                    setTimeout(() => {
                        showCustomAlert(
                            "Вітаємо, Адміністраторе! 👋", 
                            `У вас є <b>НОВІ ЗАЯВКИ</b>:<br><br>
                            <i class="bi bi-person-plus-fill text-primary me-2"></i> Очікують підтвердження: <b class="text-danger fs-5">${r.pendingUsers}</b><br>
                            <i class="bi bi-key-fill text-warning me-2"></i> Забули пароль: <b class="text-danger fs-5">${r.pendingRecoveries}</b><br><br>
                            Перевірте меню <b>"Користувачі"</b> та <b>"Журнал подій"</b>.`, 
                            "admin"
                        );
                        
                    }, 1000);
                }
                
                maintenanceActive = r.maintenance;
                const btnM = document.getElementById('btnMaintenance');
                if (maintenanceActive && btnM) { btnM.classList.replace('btn-outline-secondary', 'btn-danger'); btnM.classList.add('active'); btnM.innerHTML = `<i class="bi bi-cone-striped me-2"></i>Вимкнути роботи`; }
            } else {
                selectedUnit = r.unit; if(uf) { uf.innerHTML = `<option value="${r.unit}">${r.unit}</option>`; uf.value = r.unit; uf.disabled = true; }
                document.getElementById('adminPanel').classList.add('d-none'); document.getElementById('btnUserReport').classList.remove('d-none');
            } 
            document.getElementById('login-screen').classList.add('d-none'); document.getElementById('app-screen').classList.remove('d-none'); 
            loadData();
        } 
    }).catch(() => { alert("Немає зв'язку з сервером!"); b.disabled = false; b.innerText = "УВІЙТИ"; });
}
// === КРАСИВІ СПОВІЩЕННЯ ЗАМІСТЬ ALERT ===
// === КРАСИВІ СПОВІЩЕННЯ ЗАМІСТЬ ALERT ===
function showCustomAlert(title, message, type = 'info') {
    document.getElementById('alertTitle').innerHTML = title;
    document.getElementById('alertMessage').innerHTML = message;
    
    let iconHtml = '';
    if (type === 'admin') {
        iconHtml = `<div class="bg-dark text-white rounded-circle d-inline-flex align-items-center justify-content-center shadow" style="width: 80px; height: 80px;"><i class="bi bi-shield-lock-fill" style="font-size: 3rem;"></i></div>`;
    } else if (type === 'warning') {
        iconHtml = `<div class="bg-warning text-dark rounded-circle d-inline-flex align-items-center justify-content-center shadow" style="width: 80px; height: 80px;"><i class="bi bi-exclamation-triangle-fill" style="font-size: 3rem;"></i></div>`;
    } else if (type === 'success') {
        iconHtml = `<div class="bg-success text-white rounded-circle d-inline-flex align-items-center justify-content-center shadow" style="width: 80px; height: 80px;"><i class="bi bi-check-lg" style="font-size: 3rem;"></i></div>`;
    } else {
        iconHtml = `<div class="bg-primary text-white rounded-circle d-inline-flex align-items-center justify-content-center shadow" style="width: 80px; height: 80px;"><i class="bi bi-info-lg" style="font-size: 3rem;"></i></div>`;
    }
    document.getElementById('alertIconContainer').innerHTML = iconHtml;
    
    const modalEl = document.getElementById('customAlertModal');
    // Беремо існуюче вікно, щоб не створювати їх десятки штук (захист від сірого екрану)
    let modalInstance = bootstrap.Modal.getInstance(modalEl);
    if (!modalInstance) {
        modalInstance = new bootstrap.Modal(modalEl);
    }
    modalInstance.show();
}
// === ТЕХ РОБОТИ ===
function toggleMaintenance() {
    const btn = document.getElementById('btnMaintenance'), icon = btn.querySelector('i');
    icon.className = "spinner-border spinner-border-sm";
    
    fetch('/api/maintenance', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({status: !maintenanceActive}) })
    .then(r=>r.json()).then(res => {
        if(res.success) {
            maintenanceActive = res.status;
            if(maintenanceActive) { btn.classList.replace('btn-outline-secondary', 'btn-danger'); btn.classList.add('active'); btn.innerHTML = `<i class="bi bi-cone-striped me-2"></i>Вимкнути роботи`; } 
            else { btn.classList.replace('btn-danger', 'btn-outline-secondary'); btn.classList.remove('active'); btn.innerHTML = `<i class="bi bi-cone-striped"></i>`; }
            if(res.status) {
                showCustomAlert("Технічні роботи", "Режим технічних робіт <b>УВІМКНЕНО</b>.<br>Нові користувачі не зможуть увійти в систему.", "warning");
            } else {
                showCustomAlert("Доступ відкрито", "Режим технічних робіт <b>ВИМКНЕНО</b>.<br>Система працює у штатному режимі.", "success");
            }
        }
    });
}

function loadData() {
    document.getElementById('loader').style.display = 'flex';
    fetch(`/api/data?unit=${(currentUserData.role === 'admin') ? 'All' : currentUserData.unit}`).then(r => r.json()).then(d => {
        DB = d.vehicles || []; cityCoords = d.coords || {}; ALL_LOCATIONS = d.locations || []; 
        if (document.getElementById('unitFilter')) populateUnitFilter(); 
        document.getElementById('loader').style.display = 'none'; 
        if(currentUserData.role !== 'admin' && selectedUnit !== 'All') { const uf = document.getElementById('unitFilter'); if(uf) uf.value = selectedUnit; }
        renderTable(); updateStats(); if(typeof initMap === 'function') setTimeout(() => { initMap(); }, 500);
    });
}

// === 🚚 АНІМАЦІЯ ВАНТАЖІВКИ ===
function playTruckOverlay(txt1, txt2, isReturn = false) {
    const o = document.getElementById('truck-loader-overlay'), a = document.getElementById('truckButtonAnim');
    const tD = document.getElementById('truckTextDefault'), tS = document.getElementById('truckTextSuccess');
    if(tD) tD.innerText = txt1; if(tS) tS.innerHTML = `${txt2} <svg viewbox="0 0 12 10"><polyline points="1.5 6 4.5 9 10.5 1"></polyline></svg>`;
    
    if(isReturn) a.classList.add('is-return'); else a.classList.remove('is-return');
    
    if(o) o.classList.add('active');
    if(a) { a.classList.remove('animate'); void a.offsetWidth; a.classList.add('animate'); }
    setTimeout(() => { if(o) o.classList.remove('active'); if(a) a.classList.remove('animate'); }, 9500); 
}

function submitDeployment() { 
    const mv = selectedTractor || selectedTruck; if(!mv) { alert("Оберіть Тягач або Вантажівку!"); return; }
    const f = { tractorID: mv.id, trailerID: selectedTrailer ? selectedTrailer.id : null, from: document.getElementById('depFrom').value, to: document.getElementById('depTo').value, cargo: document.getElementById('depCargo').value, doc: document.getElementById('depDoc').value, date: document.getElementById('depDate').value, returnDate: document.getElementById('depReturnDate').value }; 
    bootstrap.Modal.getInstance(document.getElementById('deployModal')).hide(); 
    playTruckOverlay("Відправка техніки...", "В дорозі!", false);
    fetch('/api/deployments/create', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(f) }).then(() => { loadData(); });
}

function submitFinishDeploy() { 
    bootstrap.Modal.getInstance(document.getElementById('finishDeployModal')).hide(); 
    playTruckOverlay("Розвантаження...", "На базі!", true); // true = Анімація задом
    fetch('/api/deployments/finish', { method: 'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({vehicleId: document.getElementById('finDepId').value}) }).then(() => { loadData(); }); 
}

function startTruckUpdate() {
    const i = document.querySelector('#headerRoundBtn i'); if(i) i.classList.add('spin-animation'); 
    playTruckOverlay("Оновлення даних...", "Оновлено!", false);
    fetch('/api/updates/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login: currentUserData.login }) }).then(r=>r.json()).then(res => {
        if(res.success) { const b = document.getElementById('btnUserReport'); if(b){ b.innerHTML = `<i class="bi bi-check-lg me-2"></i>Оновлено о ${res.time}`; b.classList.remove('btn-success'); b.classList.add('btn-outline-success'); } }
        setTimeout(()=>{ if(i) i.classList.remove('spin-animation'); }, 9500);
    });
}
function reportUpdate() { startTruckUpdate(); }

function submitRepair() {
    if(!repairVehicle) return; const b = document.querySelector('#repairModal .btn-warning'); b.innerText = "Збереження...";
    fetch('/api/repairs/create', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: repairVehicle.id, reason: document.getElementById('repReason').value, est: document.getElementById('repEst').value, date: document.getElementById('repDate').value }) }).then(() => { loadData(); bootstrap.Modal.getInstance(document.getElementById('repairModal')).hide(); b.innerText = "ВІДПРАВИТИ"; });
}
function submitFinishRepair() { fetch('/api/repairs/finish', { method: 'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({vehicleId: document.getElementById('finRepId').value}) }).then(() => { loadData(); bootstrap.Modal.getInstance(document.getElementById('finishRepairModal')).hide(); }); }

// === ТАБЛИЦЯ ТА ФІЛЬТРИ ===
function renderTable(){
  const term = document.getElementById('searchInp').value.toLowerCase().trim(), container = document.getElementById('units-container'); container.innerHTML = "";
  const filteredDB = DB.filter(r => {
      if (selectedUnit !== "All" && r.unit !== selectedUnit) return false;
      if (filterCat !== 'All') { const catL = r.category.toLowerCase(), filtL = filterCat.toLowerCase(); if (!catL.includes(filtL) && !catL.includes(filtL.replace("вантажні ", "").replace("сідельні ", ""))) return false; }
      if (currentStatusFilter) {
          let s = r.status.toLowerCase(), c = r.condition.toLowerCase();
          if (currentStatusFilter === 'Вільн') { if (s.includes('залучен') || !c.includes('справна') || c.includes('ремонт')) return false; } 
          else if (currentStatusFilter === 'Зчеплені') { if (!r.pairedWith) return false; } 
          else if (currentStatusFilter === 'Ремонт') { if ((!c.includes('ремонт') && !c.includes('несправна')) || c.includes('списання')) return false; } 
          else if (currentStatusFilter === 'Списан') { if (!c.includes('списання')) return false; } 
          else if (currentStatusFilter !== 'Total') { if (!s.includes(currentStatusFilter.toLowerCase())) return false; }
      }
      if (term && !(r.plate.toLowerCase().includes(term) || r.makeModel.toLowerCase().includes(term))) return false; return true;
  });

  const units = [...new Set(filteredDB.map(r => r.unit).filter(u => u))].sort();
  if (units.length === 0) { container.innerHTML = `<div class="text-center text-muted p-5">Нічого не знайдено</div>`; return; }
  
  units.forEach((unitName) => {
      let unitVehicles = filteredDB.filter(r => r.unit === unitName); if (unitVehicles.length === 0) return;
      const total = unitVehicles.length, free = unitVehicles.filter(r => !r.status.toLowerCase().includes('залучен') && r.condition.toLowerCase().includes('справна')).length, busy = unitVehicles.filter(r => r.status.toLowerCase().includes('залучен')).length, repair = unitVehicles.filter(r => r.condition.toLowerCase().includes('ремонт')).length;
      const isOpen = (term.length > 0 || units.length === 1) ? 'block' : 'none', activeClass = (term.length > 0 || units.length === 1) ? 'active' : '', rot = (term.length > 0 || units.length === 1) ? 'rotate(180deg)' : 'rotate(0deg)';
      
      const rowsHTML = unitVehicles.map(r => {
          let b = "bg-secondary", s = r.status.toLowerCase(), c = r.condition.toLowerCase(), statusText = r.condition;
          if (s.includes("залучен")) { b = "bg-danger"; statusText = "Залучений"; } else if (c.includes("ремонт")) { b = "bg-warning text-dark"; statusText = "В ремонті"; } else if (c.includes("списання")) { b = "bg-dark text-white"; statusText = "Списання"; } else if (c.includes("справна")) { b = "bg-success"; statusText = "Справна"; }
          
          let acts = `<button class="btn btn-sm btn-light border rounded-circle me-1 shadow-sm" title="Деталі" onclick="openDetail('${r.id}')"><i class="bi bi-eye-fill text-primary"></i></button>`;
          if (s.includes("залучен")) { acts += `<button class="btn btn-sm btn-dark text-white rounded-circle shadow-sm me-1" title="Карта" onclick='goToMapRoute("${r.id}")'><i class="bi bi-geo-alt-fill"></i></button><button class="btn btn-sm btn-danger rounded-circle shadow-sm me-1" title="Маршрутний лист" onclick="openDeploymentInfo('${r.id}')"><i class="bi bi-file-earmark-text"></i></button>`; }
          if (c.includes("ремонт")) { acts += `<button class="btn btn-sm btn-warning rounded-circle shadow-sm" title="Інформація про ремонт" onclick="openRepairInfo('${r.id}')"><i class="bi bi-wrench"></i></button>`; }
          return `<tr><td style="width: 45%; padding-left: 20px;"><div class="car-flex"><div class="car-icon"><i class="bi bi-truck"></i></div><div class="car-details"><div class="car-title">${r.makeModel}</div><div class="car-sub">${r.category}</div></div></div></td><td style="width: 20%;"><span class="badge-plate">${r.plate}</span></td><td style="width: 20%;"><span class="badge-status badge ${b}">${statusText}</span></td><td class="text-end pe-4" style="width: 15%;">${acts}</td></tr>`;
      }).join('');
      container.innerHTML += `<div class="unit-card"><div class="unit-header ${activeClass}" onclick="toggleUnit(this)"><div class="unit-title"><i class="bi bi-building"></i> ${unitName}</div><div class="unit-stats"><span class="badge-stat bs-total">Всього: ${total}</span><span class="badge-stat bs-free"><i class="bi bi-check-circle-fill me-1"></i> ${free}</span><span class="badge-stat bs-busy"><i class="bi bi-send-fill me-1"></i> ${busy}</span><span class="badge-stat bs-repair"><i class="bi bi-tools me-1"></i> ${repair}</span><i class="bi bi-chevron-down unit-arrow ms-2" style="transform:${rot}"></i></div></div><div class="unit-body" style="display:${isOpen}"><table class="inner-table"><tbody>${rowsHTML}</tbody></table></div></div>`;
  });
}
function toggleUnit(h) { const b = h.nextElementSibling, a = h.querySelector('.unit-arrow'); if (b.style.display === 'block') { b.style.display = 'none'; h.classList.remove('active'); a.style.transform = 'rotate(0deg)'; } else { b.style.display = 'block'; h.classList.add('active'); a.style.transform = 'rotate(180deg)'; } }
function populateUnitFilter(){ const s = document.getElementById('unitFilter'); if(!s||s.disabled)return; const u = [...new Set(DB.map(x=>x.unit))].sort(); s.innerHTML = '<option value="All">Всі підрозділи</option>'; u.forEach(x=>s.innerHTML+=`<option value="${x}">${x}</option>`); }
function filterByUnit(s){ selectedUnit=s.value; renderTable(); updateStats(); }
function setFilter(c, btn){ filterCat = c; document.querySelectorAll('#mainTabs .filter-btn').forEach(x => x.classList.remove('active')); btn.classList.add('active'); updateStats(); renderTable(); }
function filterByStatus(s){ currentStatusFilter = (currentStatusFilter === s) ? null : s; updateStats(); renderTable(); }
function updateStats(){ 
      const d = DB.filter(r => { if (selectedUnit !== "All" && r.unit !== selectedUnit) return false; if (filterCat !== 'All') { const catL = r.category.toLowerCase(), filtL = filterCat.toLowerCase(); if (!catL.includes(filtL) && !catL.includes(filtL.replace("вантажні ", "").replace("сідельні ", ""))) return false; } return true; });
      
      if(document.getElementById('stTotal')) document.getElementById('stTotal').innerText = d.length; 
      if(document.getElementById('stDeployed')) document.getElementById('stDeployed').innerText = d.filter(x => x.status.toLowerCase().includes('залучен')).length; 
      if(document.getElementById('stFree')) document.getElementById('stFree').innerText = d.filter(x => !x.status.toLowerCase().includes('залучен') && x.condition.toLowerCase().includes('справна')).length; 
      if(document.getElementById('stPaired')) document.getElementById('stPaired').innerText = d.filter(x => x.pairedWith).length;
      if(document.getElementById('stRepair')) document.getElementById('stRepair').innerText = d.filter(x => x.condition.toLowerCase().includes('ремонт')).length; 
      
      document.querySelectorAll('.stat-card').forEach(el => el.classList.remove('active')); 
      const map = { 'Total':'cardTotal', 'Вільн':'cardFree', 'Залучен':'cardDeployed', 'Зчеплені':'cardPaired', 'Ремонт':'cardRepair' };
      if(map[currentStatusFilter || 'Total'] && document.getElementById(map[currentStatusFilter || 'Total'])) document.getElementById(map[currentStatusFilter || 'Total']).classList.add('active'); 
      if(typeof updateMapWidget === 'function') updateMapWidget();
}

// === ДЕТАЛІ ТА ЗЧЕПЛЕННЯ ===
function openDetail(id){
    currentVehicle = DB.find(x => String(x.id) === String(id)); 
    if(!currentVehicle) return;
    
    document.getElementById('dTitle').innerText = currentVehicle.makeModel; 
    document.getElementById('dPlate').innerText = currentVehicle.plate;
    document.getElementById('dCond').value = currentVehicle.condition; 
    document.getElementById('dStat').value = currentVehicle.status; 
    document.getElementById('dUnit').value = currentVehicle.unit;
    
    const c = document.getElementById('dynamicFields'); 
    c.innerHTML = ""; 
    
    let hasDetails = false;

    // РОЗПАКОВУЄМО ВСІ ДАНІ З EXCEL
    if(currentVehicle.details && currentVehicle.details !== "{}" && currentVehicle.details !== "null") {
        try {
            const parsedDetails = typeof currentVehicle.details === 'string' ? JSON.parse(currentVehicle.details) : currentVehicle.details;
            
            for (const [key, val] of Object.entries(parsedDetails)) { 
                if(val !== "" && val !== null && val !== undefined) { 
                    hasDetails = true;
                    let i = "bi-card-text", k = key.toLowerCase(); 
                    
                    // Підбираємо красиві іконки для різних колонок
                    if(k.includes("рік")) i = "bi-calendar"; 
                    else if(k.includes("номер") || k.includes("vin")) i = "bi-upc"; 
                    else if(k.includes("вантаж")) i = "bi-box-seam";
                    else if(k.includes("марка") || k.includes("модель") || k.includes("тип")) i = "bi-truck";
                    else if(k.includes("піротех")) i = "bi-fire text-danger";
                    
                    // Якщо піротехніка "Так" - виділяємо червоним
                    let valClass = "";
                    if(k.includes("піротех") && String(val).toLowerCase() === "так") valClass = "fw-bold text-danger";
                    
                    c.innerHTML += `<div class="detail-item"><div class="detail-label"><i class="bi ${i} me-1"></i> ${key}</div><div class="detail-value ${valClass}">${val}</div></div>`; 
                } 
            }
        } catch(e) { console.error("Помилка парсингу деталей"); }
    } 
    
    if (!hasDetails) {
        c.innerHTML += `<div class="p-3 text-center text-muted small rounded bg-light border">Детальна інформація відсутня.</div>`;
    }
    
    renderPairingSection(); 
    new bootstrap.Modal(document.getElementById('detailModal')).show();
}
function saveDetails() { 
    const b = document.querySelector('#detailModal .btn-primary'); b.innerText = "Збереження..."; b.disabled = true;
    fetch('/api/vehicles/update', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: currentVehicle.id, condition: document.getElementById('dCond').value, status: document.getElementById('dStat').value, unit: document.getElementById('dUnit').value }) }).then(() => { loadData(); bootstrap.Modal.getInstance(document.getElementById('detailModal')).hide(); b.innerText = "Зберегти зміни"; b.disabled = false; });
}
function renderPairingSection() {
    const c = document.getElementById('pairingSection'); const pId = currentVehicle.pairedWith; let h = `<h6 class="fw-bold text-uppercase text-success mb-3 small"><i class="bi bi-link-45deg me-2"></i>Зчеплення</h6>`;
    if (pId) { let p = DB.find(x => String(x.id) === String(pId)); h += `<div class="d-flex justify-content-between align-items-center bg-light p-3 rounded border border-success"><div class="d-flex align-items-center gap-3"><div class="bg-success text-white rounded-circle p-2"><i class="bi bi-link fs-4"></i></div><div><div class="fw-bold text-dark">${p ? p.makeModel : "Невідомий транспорт"}</div><div class="badge bg-white text-success border">${p ? p.plate : pId}</div></div></div><button class="btn btn-sm btn-outline-danger fw-bold rounded-pill" onclick="unpairVehicle()"><i class="bi bi-x-lg me-1"></i>Роз'єднати</button></div>`; } 
    else { h += `<div class="text-center py-2"><div class="text-muted small mb-3">Техніка не у складі автопоїзда</div><button class="btn btn-outline-dark btn-sm rounded-pill px-4" onclick="togglePairSearch(true)"><i class="bi bi-plus-lg me-1"></i>Додати зчіпку</button><div id="pairSearchBlock" class="d-none mt-3 text-start"><input id="pairSearchInput" class="form-control form-control-sm mb-2" placeholder="Введіть номер або марку..." oninput="fillPairList()"><div id="pairList" class="list-group shadow-sm" style="max-height:150px; overflow:auto;"></div></div></div>`; }
    c.innerHTML = h;
}
function togglePairSearch(show){ const b = document.getElementById('pairSearchBlock'); if(show) { b.classList.remove('d-none'); fillPairList(); } else { b.classList.add('d-none'); } }
function fillPairList(){ 
    const term = document.getElementById('pairSearchInput').value.toLowerCase(), list = document.getElementById('pairList'); list.innerHTML = ""; 
    const iAmTractor = currentVehicle.category.toLowerCase().includes("тягач") || currentVehicle.category.toLowerCase().includes("сідельн");
    const cands = DB.filter(v => { 
        if (v.unit !== currentVehicle.unit || v.condition !== "Справна" || v.pairedWith) return false;
        const vCat = v.category.toLowerCase();
        if (iAmTractor && !vCat.includes("напівпричеп") && !vCat.includes("причеп")) return false; if (!iAmTractor && !vCat.includes("тягач") && !vCat.includes("сідельн")) return false;
        if (term && !(v.plate.toLowerCase().includes(term) || v.makeModel.toLowerCase().includes(term))) return false; return true; 
    }); 
    if(cands.length === 0) { list.innerHTML = '<div class="text-muted small p-2">Не знайдено</div>'; return; }
    cands.slice(0, 10).forEach(v => { list.innerHTML += `<button class="list-group-item list-group-item-action d-flex justify-content-between align-items-center" onclick='selectPair("${v.id}")'><div><span class="fw-bold">${v.plate}</span> <span class="small text-muted">${v.makeModel}</span></div><i class="bi bi-link-45deg"></i></button>`; }); 
}
function selectPair(id) { document.getElementById('pairList').innerHTML = '<div class="p-2 text-center text-primary">Зчеплення...</div>'; fetch('/api/relations/create', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mainId: currentVehicle.id, slaveId: id }) }).then(r => r.json()).then(res => { if(res.success) { currentVehicle.pairedWith = id; document.getElementById('pairSearchBlock').classList.add('d-none'); renderPairingSection(); loadData(); } else { fillPairList(); alert("Помилка"); } }); }
function unpairVehicle() { if(!confirm("Роз'єднати?")) return; document.getElementById('pairingSection').innerHTML = '<div class="p-2 text-center text-muted">Роз\'єднання...</div>'; fetch('/api/relations/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: currentVehicle.id }) }).then(() => { currentVehicle.pairedWith = null; renderPairingSection(); loadData(); }); }

// === МОДАЛКИ СТВОРЕННЯ ===
function openDeploymentModal(){
    const m = new bootstrap.Modal(document.getElementById('deployModal'));
    document.getElementById('depTractor').value=""; document.getElementById('depTruck').value=""; document.getElementById('depTrailer').value=""; document.getElementById('depTo').value=""; document.getElementById('depCargo').value=""; document.getElementById('depDoc').value="";
    selectedTractor = null; selectedTruck = null; selectedTrailer = null;
    document.getElementById('depDate').value = new Date().toISOString().split('T')[0]; document.getElementById('depReturnDate').value = "";
    const from = document.getElementById('depFrom');
    if(currentUserData.role === 'admin' || selectedUnit === 'All') { from.value = ""; from.removeAttribute('readonly'); } else { from.value = currentUserData.unit; from.setAttribute('readonly', true); }
    m.show();
}
function openRepairModal(){ const m = new bootstrap.Modal(document.getElementById('repairModal')); document.getElementById('repVehicle').value = ""; document.getElementById('repReason').value = ""; document.getElementById('repDate').value = new Date().toISOString().split('T')[0]; document.getElementById('repVehicleList').style.display = 'none'; repairVehicle = null; m.show(); }
function searchCity(i) { const val = i.value.toLowerCase().trim(), list = i.parentElement.nextElementSibling; list.innerHTML = ''; if(val.length < 1) { list.style.display='none'; return; } const match = ALL_LOCATIONS.filter(l => l.toLowerCase().includes(val)); if(match.length > 0) { list.style.display='block'; match.slice(0, 10).forEach(l => { const d = document.createElement('div'); d.className = 'autocomplete-item'; d.innerHTML = `<i class="bi bi-geo-alt-fill"></i> ${l}`; d.onclick = function() { i.value = l; list.style.display = 'none'; }; list.appendChild(d); }); } else list.style.display='none'; }
document.addEventListener('click', e => { if (!e.target.closest('.autocomplete-list') && !e.target.closest('input')) document.querySelectorAll('.autocomplete-list').forEach(l => l.style.display = 'none'); });
function searchTractor(i) { const val = i.value.toLowerCase(), list = document.getElementById('depTractorList'); list.innerHTML = ''; if(val.length < 1) { list.style.display='none'; return; } renderAutocompleteList(list, DB.filter(v => v.category.toLowerCase().includes("тягач") && (v.plate.toLowerCase().includes(val) || v.makeModel.toLowerCase().includes(val))).slice(0, 5), 'selTrac'); }
function searchTruck(i) { const val = i.value.toLowerCase(), list = document.getElementById('depTruckList'); list.innerHTML = ''; if(val.length < 1) { list.style.display='none'; return; } renderAutocompleteList(list, DB.filter(v => v.category.toLowerCase().includes("вантажні автомобілі") && (v.plate.toLowerCase().includes(val) || v.makeModel.toLowerCase().includes(val))).slice(0, 5), 'selTruck'); }
function searchTrailer(i) { const val = i.value.toLowerCase(), list = document.getElementById('depTrailerList'); list.innerHTML = ''; if(val.length < 1) { list.style.display='none'; return; } renderAutocompleteList(list, DB.filter(v => v.category.toLowerCase().includes("причеп") && (v.plate.toLowerCase().includes(val) || v.makeModel.toLowerCase().includes(val))).slice(0, 5), 'selTrail'); }
function searchRepairVehicle(i) { const val = i.value.toLowerCase(), list = document.getElementById('repVehicleList'); list.innerHTML = ''; if(val.length < 1) { list.style.display='none'; return; } const match = DB.filter(v => (v.plate.toLowerCase().includes(val) || v.makeModel.toLowerCase().includes(val))).slice(0,5); if(match.length > 0) { list.style.display='block'; match.forEach(v => { list.innerHTML += `<div class="autocomplete-item" onclick="selRepVeh('${v.plate}','${v.id}')"><b>${v.plate}</b> - ${v.makeModel}</div>`; }); } else list.style.display='none'; }
function renderAutocompleteList(el, data, func) {
    if(data.length > 0) { 
        el.style.display='block'; el.innerHTML = '';
        data.forEach(v => { 
            const busy = v.status.toLowerCase().includes("залучен"), rep = v.condition.toLowerCase().includes("ремонт"), avail = !busy && !rep;
            const d = document.createElement('div'); d.className = "autocomplete-item";
            if (!avail) { d.classList.add("disabled"); d.innerHTML = `<b>${v.plate}</b> - ${v.makeModel} ${busy ? `<span class="badge bg-danger text-white ms-2" style="font-size:0.7em">ЗАЛУЧЕНИЙ</span>` : `<span class="badge bg-warning text-dark ms-2" style="font-size:0.7em">РЕМОНТ</span>`}`; } 
            else { d.innerHTML = `<b>${v.plate}</b> - ${v.makeModel}`; d.onclick = function() { if (func === 'selTrac') selTrac(v.plate, v.id); else if (func === 'selTruck') selTruck(v.plate, v.id); else if (func === 'selTrail') selTrail(v.plate, v.id); }; }
            el.appendChild(d);
        }); 
    } else el.style.display='none';
}
function selTrac(p, id) { selectedTractor = {id: id}; document.getElementById('depTractor').value = p; document.getElementById('depTractorList').style.display='none'; selectedTruck = null; document.getElementById('depTruck').value = ""; }
function selTruck(p, id) { selectedTruck = {id: id}; document.getElementById('depTruck').value = p; document.getElementById('depTruckList').style.display='none'; selectedTractor = null; document.getElementById('depTractor').value = ""; }
function selTrail(p, id) { selectedTrailer = {id: id}; document.getElementById('depTrailer').value = p; document.getElementById('depTrailerList').style.display = 'none'; }
function selRepVeh(p, id) { document.getElementById('repVehicle').value = p; repairVehicle = {id: id}; document.getElementById('repVehicleList').style.display='none'; }

// === ІНФО ВІКНА ===
function openDeploymentInfo(id){
    const v = DB.find(x => String(x.id) === String(id)); if(!v) return; 
    document.getElementById('infoDepPlate').innerText = v.plate; document.getElementById('infoDepFrom').innerText = v.mission ? v.mission.from : "-"; document.getElementById('infoDepTo').innerText = v.mission ? v.mission.to : "-"; document.getElementById('infoDepCargo').innerText = v.mission ? v.mission.cargo : "-"; document.getElementById('infoDepDoc').innerText = v.mission ? v.mission.doc : "-"; document.getElementById('infoDepDate').innerText = v.mission ? v.mission.date : "-"; document.getElementById('infoDepReturnDate').innerText = v.mission ? v.mission.returnDate : "-"; 
    const bF = document.getElementById('btnFinishDeploy'), bD = document.getElementById('btnDetailDeploy'), nF = bF.cloneNode(true), nD = bD.cloneNode(true); bF.parentNode.replaceChild(nF, bF); bD.parentNode.replaceChild(nD, bD);
    nF.onclick = function(){ const c = document.querySelector('#infoDeployModal .btn-close'); if(c) c.click(); setTimeout(() => { openFinishDeployModal(id); }, 300); }; 
    nD.onclick = function(){ const c = document.querySelector('#infoDeployModal .btn-close'); if(c) c.click(); setTimeout(() => { openDetail(id); }, 300); }; new bootstrap.Modal(document.getElementById('infoDeployModal')).show();
}
function openRepairInfo(id) {
    const v = DB.find(x => String(x.id) === String(id)); if (!v) return;
    document.getElementById('infoRepPlate').innerText = `${v.plate} (${v.makeModel})`;
    if (v.repair) { document.getElementById('infoRepReason').innerText = v.repair.reason || "Причина не вказана"; document.getElementById('infoRepStart').innerText = v.repair.dateStart || "-"; document.getElementById('infoRepEnd').innerText = v.repair.estEnd || "-"; } 
    else { document.getElementById('infoRepReason').innerText = "Статус змінено вручну (через картку). Для повернення в стрій натисніть Завершити."; document.getElementById('infoRepStart').innerText = "-"; document.getElementById('infoRepEnd').innerText = "-"; }
    const bF = document.getElementById('btnFinishRepair'), bD = document.getElementById('btnDetailRepair'), nF = bF.cloneNode(true), nD = bD.cloneNode(true); bF.parentNode.replaceChild(nF, bF); bD.parentNode.replaceChild(nD, bD);
    nF.onclick = function() { const m = bootstrap.Modal.getInstance(document.getElementById('infoRepairModal')); if(m) m.hide(); setTimeout(() => { openFinishRepairModal(id); }, 200); };
    nD.onclick = function() { openDetail(id); }; new bootstrap.Modal(document.getElementById('infoRepairModal')).show();
}
function openFinishDeployModal(id) { document.getElementById('finDepId').value=id; new bootstrap.Modal(document.getElementById('finishDeployModal')).show(); }
function openFinishRepairModal(id) { document.getElementById('finRepId').value=id; new bootstrap.Modal(document.getElementById('finishRepairModal')).show(); }

// === ПРОФІЛЬ ТА ЮЗЕРИ ===
function openProfileModal(){ document.getElementById('profLogin').value = currentUserData.login || ""; document.getElementById('profName').value = currentUserData.name || ""; document.getElementById('profPass').value = ""; const b = document.getElementById('profUnitBadge'); if(b) b.innerText = currentUserData.unit || "Користувач"; new bootstrap.Modal(document.getElementById('profileModal')).show(); }
function saveUserProfile(){ const n = document.getElementById('profName').value, pass = document.getElementById('profPass').value, l = currentUserData.login; if(!pass || !n) { alert("Заповніть всі поля!"); return; } const b = document.querySelector('#profileModal .btn-primary'), o = b.innerText; b.disabled = true; b.innerText = "Збереження..."; fetch('/api/profile/update', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({login:l, password:pass, name:n}) }).then(r=>r.json()).then(res=>{ b.disabled=false; b.innerText=o; if(res.success){ currentUserData.name=n; document.getElementById('userUnitDisplay').innerText=n; bootstrap.Modal.getInstance(document.getElementById('profileModal')).hide(); alert("Оновлено!"); } else alert("Помилка"); }); }

function openUsersModal() { resetUserForm(); loadUsers(); new bootstrap.Modal(document.getElementById('usersModal')).show(); }
function loadUsers() { document.getElementById('usersTableBody').innerHTML = '<tr><td colspan="5" class="text-center p-3"><div class="spinner-border text-primary"></div></td></tr>'; fetch('/api/users').then(r => r.json()).then(d => { usersList = d; renderUsersTable(); }); }
function renderUsersTable() {
    const t = document.getElementById('usersTableBody'); t.innerHTML = ""; if(usersList.length === 0) { t.innerHTML = '<tr><td colspan="5" class="text-center p-3 text-muted">Порожньо</td></tr>'; return; }
    usersList.forEach(u => { const isM = (u.login === 'admin'), c = u.verified ? "" : "table-warning", sw = isM ? '<span class="badge bg-success">Admin</span>' : `<div class="form-check form-switch d-flex justify-content-end"><input class="form-check-input" type="checkbox" role="switch" ${u.verified ? 'checked' : ''} onchange="toggleVerify(this, ${u.row})"></div>`, b = `<div class="btn-group shadow-sm"><button class="btn btn-sm btn-outline-primary bg-white" onclick="startEditUser(${u.row}, '${u.login}', '${u.password}', '${u.unit}', '${u.fullName || ''}', '${u.phone || ''}')"><i class="bi bi-pencil-fill"></i></button>${!isM ? `<button class="btn btn-sm btn-outline-danger bg-white" onclick="deleteUser(${u.row}, '${u.login}')"><i class="bi bi-trash-fill"></i></button>` : ''}</div>`; t.innerHTML += `<tr class="${c}"><td class="ps-3" style="width:100px;">${b}</td><td><div class="fw-bold">${u.login}</div><div class="small text-muted">${u.fullName || '-'}</div></td><td><div class="small text-primary"><i class="bi bi-telephone"></i> ${u.phone||'-'}</div><div class="small text-secondary"><i class="bi bi-envelope"></i> ${u.email||'-'}</div></td><td><span class="badge bg-light text-dark border text-wrap">${u.unit}</span></td><td class="pe-3 text-end">${sw}</td></tr>`; });
}
function startEditUser(r, l, p, u, f, ph) { document.getElementById('editRowIndex').value = r; document.getElementById('uLogin').value = l; document.getElementById('uLogin').disabled = true; document.getElementById('uPass').value = p; document.getElementById('uUnit').value = u; document.getElementById('uFullName').value = f; document.getElementById('uPhone').value = ph; const b = document.querySelector('#userForm button[type="submit"]'); b.className = "btn btn-warning w-100 fw-bold shadow-sm text-dark btn-sm"; b.innerHTML = `<i class="bi bi-pencil-square me-1"></i>ОНОВИТИ`; }
function saveUser(e) { e.preventDefault(); const r = document.getElementById('editRowIndex').value, l = document.getElementById('uLogin').value, p = document.getElementById('uPass').value, u = document.getElementById('uUnit').value, f = document.getElementById('uFullName').value, ph = document.getElementById('uPhone').value, b = e.target.querySelector('button[type="submit"]'), o = b.innerHTML; b.innerHTML = '<span class="spinner-border spinner-border-sm"></span>...'; b.disabled = true; fetch(r ? '/api/users/edit' : '/api/users/add', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({row:r, login:l, password:p, unit:u, fullName:f, phone:ph}) }).then(rx => rx.json()).then(res => { if(!res.success && res.message) alert(res.message); resetUserForm(); loadUsers(); }).catch(()=>{alert("Помилка!"); b.innerHTML=o; b.disabled=false;}); }
function deleteUser(r, l) { if(!confirm(`Видалити ${l}?`)) return; fetch('/api/users/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ row: r }) }).then(() => loadUsers()); }
function toggleVerify(cb, r) { const s = cb.checked; cb.disabled = true; fetch('/api/users/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ row: r, status: s }) }).then(rx => rx.json()).then(res => { cb.disabled = false; if(!res.success) { cb.checked = !s; alert("Помилка!"); } else { const u = usersList.find(x => x.row === r); if(u) u.verified = s; } }); }
function resetUserForm() { const b = document.querySelector('#userForm button[type="submit"]'); if(b){b.innerHTML = `<i class="bi bi-check-lg me-1"></i>ЗБЕРЕГТИ`; b.className = "btn btn-success w-100 fw-bold shadow-sm"; b.disabled = false;} document.getElementById('userForm').reset(); document.getElementById('editRowIndex').value = ""; document.getElementById('uLogin').disabled = false; }

// === КОНТРОЛЬ ОНОВЛЕНЬ ===
function openUpdateControlModal() { document.getElementById('ucDateHeader').innerText = new Date().toLocaleDateString('uk-UA', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }); currentUpdateFilter = null; document.querySelectorAll('.stat-card').forEach(c => c.classList.remove('active')); loadUpdateStats(); new bootstrap.Modal(document.getElementById('updateControlModal')).show(); }
function loadUpdateStats() { document.getElementById('updateControlBody').innerHTML = '<tr><td colspan="3" class="text-center p-4"><div class="spinner-border text-primary"></div></td></tr>'; fetch('/api/updates/stats').then(r => r.json()).then(d => { updateDataList = d; calculateAndRenderUpdates(); }); }
function calculateAndRenderUpdates() {
    const t = document.getElementById('updateControlBody'); t.innerHTML = ""; const now = new Date(), ds = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0), de = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 10, 0, 0);
    const p = updateDataList.map(u => {
        let s = 'missed', st = 'Не оновлено', tt = '-', b = 'bg-danger-subtle text-danger', ord = 3;
        if (u.lastUpdate) {
            const ud = new Date(u.lastUpdate), dDif = Math.floor(Math.abs(now - ud) / 86400000), tS = ud.toLocaleTimeString('uk-UA', {hour: '2-digit', minute:'2-digit'}), dS = ud.toLocaleDateString('uk-UA', {day: '2-digit', month: '2-digit'});
            if (ud >= ds) { if (ud <= de) { s = 'ontime'; st = 'Вчасно'; b = 'bg-success text-white'; tt = `Сьогодні ${tS}`; ord = 1; } else { s = 'late'; st = 'Запізнення'; b = 'bg-warning text-dark'; tt = `Сьогодні ${tS}`; ord = 2; } } 
            else { s = 'missed'; ord = 3; tt = (dDif === 1) ? `Вчора ${tS}` : dS; st = (dDif === 1) ? `Не оновлено 1 день` : `Не оновлено ${dDif} дн.`; }
        } else st = "Дані відсутні";
        return { ...u, s, st, tt, b, ord };
    }).sort((a, b) => b.ord - a.ord);
    document.getElementById('statOntime').innerText = p.filter(x => x.s === 'ontime').length; document.getElementById('statLate').innerText = p.filter(x => x.s === 'late').length; document.getElementById('statMissed').innerText = p.filter(x => x.s === 'missed').length;
    const f = currentUpdateFilter ? p.filter(x => x.s === currentUpdateFilter) : p;
    if(f.length === 0) { t.innerHTML = `<tr><td colspan="3" class="text-center text-muted p-4">Порожньо</td></tr>`; return; }
    f.forEach(i => t.innerHTML += `<tr><td class="ps-4"><div class="fw-bold">${i.name}</div><div class="small text-muted">${i.login}</div></td><td class="fw-bold text-secondary">${i.tt}</td><td class="pe-4 text-end"><span class="badge ${i.b} border px-3 py-2 rounded-pill">${i.st}</span></td></tr>`);
}
function filterUpdateList(f) { if (currentUpdateFilter === f) { currentUpdateFilter = null; document.querySelectorAll('.stat-card').forEach(c=>c.classList.remove('active')); } else { currentUpdateFilter = f; document.getElementById('filterOntime').classList.toggle('active', f==='ontime'); document.getElementById('filterLate').classList.toggle('active', f==='late'); document.getElementById('filterMissed').classList.toggle('active', f==='missed'); } calculateAndRenderUpdates(); }

// === ІСТОРІЯ ТА ЛОГИ ===
function openLogsModal() { const t = document.getElementById('logsTableBody'); t.innerHTML = '<tr><td colspan="4" class="text-center p-5"><div class="spinner-border"></div></td></tr>'; new bootstrap.Modal(document.getElementById('logsModal')).show(); fetch('/api/logs').then(r => r.json()).then(d => { cachedLogs = d; renderLogsTable(d); }).catch(() => t.innerHTML = '<tr><td colspan="4" class="text-center p-5 text-danger">Помилка завантаження логів</td></tr>'); }
function renderLogsTable(d) {
    const t = document.getElementById('logsTableBody'); t.innerHTML = ""; if (!d || d.length === 0) { t.innerHTML = '<tr><td colspan="4" class="text-center p-4">Порожньо</td></tr>'; return; }
    const gr = {}; d.forEach(r => { let dk = r.time.split(' ')[0]; if (!gr[dk]) gr[dk] = []; gr[dk].push(r); });
    Object.keys(gr).sort((a, b) => b.split('.').reverse().join('-').localeCompare(a.split('.').reverse().join('-'))).forEach((ds, i) => {
        const isT = (ds === new Date().toLocaleDateString('uk-UA', {day:'2-digit', month:'2-digit', year:'numeric'})), h = isT ? `<span class="text-success fw-bold">Сьогодні (${ds})</span>` : `<span class="fw-bold">${ds}</span>`, hid = (i === 0) ? '' : 'd-none', rot = (i === 0) ? 'rotate(180deg)' : 'rotate(0deg)';
        t.innerHTML += `<tr class="table-light" style="cursor:pointer;" onclick="toggleLogGroup(${i}, this)"><td colspan="4" class="py-2 ps-4"><div class="d-flex justify-content-between"><div><i class="bi bi-calendar-event me-2"></i> ${h}</div><div class="text-muted small me-3">${gr[ds].length} подій <i class="bi bi-chevron-down ms-2 transition-transform" style="transform:${rot}; transition:0.3s; display:inline-block;"></i></div></div></td></tr>`;
        gr[ds].forEach(r => { 
            let bClass = "bg-light text-dark border"; 
            if (r.action.includes("LOGIN")) bClass = "bg-success-subtle text-success border-success"; 
            else if (r.action.includes("FAIL")) bClass = "bg-danger-subtle text-danger border-danger"; 
            else if (r.action.includes("ADD") || r.action.includes("EDIT")) bClass = "bg-primary-subtle text-primary border-primary"; 
            else if (r.action.includes("DEPLOY") || r.action.includes("REPAIR")) bClass = "bg-warning-subtle text-dark border-warning"; 
            else if (r.action.includes("RECOVERY")) bClass = "bg-dark text-white"; 
            
            // ДОДАЄМО КНОПКУ "ЗМІНИТИ ПАРОЛЬ"
            let dets = r.details;
            if(r.action === "RECOVERY") {
                dets += `<br><button class="btn btn-sm btn-outline-primary mt-2 shadow-sm" onclick="editUserFromLog('${r.user}')"><i class="bi bi-key-fill"></i> Змінити пароль</button>`;
            }
            
            t.innerHTML += `<tr class="log-group-${i} ${hid}"><td class="ps-4 text-muted font-monospace small">${(r.time.split(' ')[1] || r.time).substring(0, 5)}</td><td class="fw-bold">${r.user}</td><td><span class="badge ${bClass} rounded-pill">${r.action}</span></td><td class="text-muted small">${dets}</td></tr>`; 
        });
    });
}
function toggleLogGroup(i, hr) { const rs = document.querySelectorAll('.log-group-' + i), arr = hr.querySelector('.bi-chevron-down'); if(rs.length===0)return; const cl = rs[0].classList.contains('d-none'); rs.forEach(r => { if(cl) r.classList.remove('d-none'); else r.classList.add('d-none'); }); if(arr) arr.style.transform = cl ? 'rotate(180deg)' : 'rotate(0deg)'; }
function filterLogs() { 
    const term = document.getElementById('searchLogs').value.toLowerCase(); if(!term) { renderLogsTable(cachedLogs); return; } 
    const t = document.getElementById('logsTableBody'); t.innerHTML = ""; 
    const f = cachedLogs.filter(r => (r.user + r.action + r.details + r.time).toLowerCase().includes(term)); 
    if(f.length === 0) { t.innerHTML = '<tr><td colspan="4" class="text-center p-3 text-muted">Нічого не знайдено</td></tr>'; return; } 
    f.forEach(r => { 
        let bClass = "bg-light text-dark"; 
        if (r.action.includes("LOGIN")) bClass = "bg-success text-white"; 
        else if (r.action.includes("FAIL")) bClass = "bg-danger text-white"; 
        else if (r.action.includes("RECOVERY")) bClass = "bg-dark text-white";
        
        let dets = r.details;
        if(r.action === "RECOVERY") {
            dets += `<br><button class="btn btn-sm btn-outline-primary mt-1 shadow-sm" onclick="editUserFromLog('${r.user}')"><i class="bi bi-key-fill"></i> Змінити пароль</button>`;
        }

        t.innerHTML += `<tr><td class="ps-4 small">${r.time}</td><td class="fw-bold">${r.user}</td><td><span class="badge ${bClass}">${r.action}</span></td><td class="small">${dets}</td></tr>`; 
    }); 
}
// === НОВА ФУНКЦІЯ: АВТОМАТИЧНИЙ ПЕРЕХІД ДО РЕДАГУВАННЯ ЮЗЕРА ===
function editUserFromLog(loginOrName) {
    // 1. Ховаємо модалку логів
    const lm = bootstrap.Modal.getInstance(document.getElementById('logsModal')); 
    if(lm) lm.hide();
    
    // 2. Завантажуємо список юзерів з бази
    fetch('/api/users').then(r => r.json()).then(data => {
        usersList = data; 
        renderUsersTable();
        
        // 3. Відкриваємо модалку юзерів
        new bootstrap.Modal(document.getElementById('usersModal')).show();
        
        // 4. Шукаємо юзера за логіном або іменем
        const u = usersList.find(x => 
            x.login.toLowerCase() === loginOrName.toLowerCase() || 
            (x.fullName && x.fullName.toLowerCase() === loginOrName.toLowerCase())
        );
        
        // 5. Заповнюємо форму
        if (u) {
            setTimeout(() => { startEditUser(u.row, u.login, u.password, u.unit, u.fullName || '', u.phone || ''); }, 400);
        } else {
            // Якщо людина зробила помилку при вводі свого логіну і система його не знайшла
            setTimeout(() => { showCustomAlert("Користувача не знайдено", `Система не змогла автоматично знайти користувача "<b>${loginOrName}</b>".<br>Можливо, він вказав дані з помилкою. Знайдіть його в списку вручну.`, "warning"); }, 400);
        }
    });
}
function openDeployHistory() { const t = document.getElementById('deployHistoryBody'); t.innerHTML = '<tr><td colspan="5" class="text-center p-5"><div class="spinner-border text-danger"></div></td></tr>'; new bootstrap.Modal(document.getElementById('deployHistoryModal')).show(); fetch('/api/history/deployments').then(r => r.json()).then(d => { cachedDeployHistory = d; renderDeployHistory(d); }); }
function renderDeployHistory(d) {
    const t = document.getElementById('deployHistoryBody'); t.innerHTML = ""; document.getElementById('stDepTotal').innerText = d.length; document.getElementById('stDepUnique').innerText = [...new Set(d.map(i => i.tractor))].length;
    if (d.length === 0) { t.innerHTML = '<tr><td colspan="5" class="text-center p-5">Порожньо</td></tr>'; return; }
    d.forEach(r => { let veh = DB.find(v => String(v.id) === String(r.tractor)), p = veh ? veh.plate : r.tractor, m = veh ? veh.makeModel : "", u = veh ? veh.unit : ""; t.innerHTML += `<tr><td class="ps-4 fw-bold text-secondary">${r.date}</td><td><div class="fw-bold text-dark">${p}</div><div class="text-muted" style="font-size:0.75rem">${m}</div>${u ? `<div class="badge bg-light text-secondary border mt-1">${u}</div>` : ''}</td><td><div class="d-flex align-items-center"><span class="text-truncate" style="max-width:150px;" title="${r.from}">${r.from}</span><i class="bi bi-arrow-right-short text-danger mx-2 fs-5"></i><span class="text-truncate" style="max-width:150px;" title="${r.to}">${r.to}</span></div></td><td><div class="fw-bold">${r.cargo}</div><div class="text-muted small">Наказ: ${r.doc || '-'}</div></td><td class="text-end pe-4">${veh ? `<button class="btn btn-sm btn-outline-primary rounded-circle" onclick="openDetail('${veh.id}'); bootstrap.Modal.getInstance(document.getElementById('deployHistoryModal')).hide();"><i class="bi bi-eye"></i></button>` : ''}</td></tr>`; });
}
function openRepairHistory() { const t = document.getElementById('repairHistoryBody'); t.innerHTML = '<tr><td colspan="4" class="text-center p-5"><div class="spinner-border text-warning"></div></td></tr>'; new bootstrap.Modal(document.getElementById('repairHistoryModal')).show(); fetch('/api/history/repairs').then(r => r.json()).then(d => { cachedRepairHistory = d; renderRepairHistory(d); }); }
function renderRepairHistory(d) {
    const t = document.getElementById('repairHistoryBody'); t.innerHTML = ""; document.getElementById('stRepTotal').innerText = d.length; document.getElementById('stRepUnique').innerText = [...new Set(d.map(i => i.vehicle))].length;
    if (d.length === 0) { t.innerHTML = '<tr><td colspan="4" class="text-center p-5">Порожньо</td></tr>'; return; }
    d.forEach(r => { let veh = DB.find(v => String(v.id) === String(r.vehicle)), p = veh ? veh.plate : r.vehicle, m = veh ? veh.makeModel : ""; t.innerHTML += `<tr><td class="ps-4"><div class="small text-muted">Початок: <span class="fw-bold text-dark">${r.start}</span></div><div class="small text-muted">Кінець: <span class="fw-bold text-success">${r.end}</span></div></td><td><div class="fw-bold text-dark">${p}</div><div class="text-muted small">${m}</div></td><td><div class="bg-light p-2 rounded border border-warning-subtle text-dark" style="max-width: 300px;">${r.reason}</div></td><td class="text-end pe-4">${veh ? `<button class="btn btn-sm btn-outline-primary rounded-circle" onclick="openDetail('${veh.id}'); bootstrap.Modal.getInstance(document.getElementById('repairHistoryModal')).hide();"><i class="bi bi-eye"></i></button>` : ''}</td></tr>`; });
}
function filterHistory(type) { const term = document.getElementById(type === 'deploy' ? 'searchDeployHist' : 'searchRepHist').value.toLowerCase(); if (type === 'deploy') { renderDeployHistory(cachedDeployHistory.filter(r => { let v = DB.find(x => String(x.id) === String(r.tractor)); return (r.from+r.to+r.cargo+r.doc+(v?v.plate+v.makeModel:"")).toLowerCase().includes(term); })); } else { renderRepairHistory(cachedRepairHistory.filter(r => { let v = DB.find(x => String(x.id) === String(r.vehicle)); return (r.reason+(v?v.plate+v.makeModel:"")).toLowerCase().includes(term); })); } }
function printHistoryTable(type) { const tid = type === 'deploy' ? 'tableDeployPrint' : 'tableRepairPrint', tit = type === 'deploy' ? 'Звіт: Історія Виїздів' : 'Звіт: Історія Ремонтів'; const c = document.getElementById(tid).cloneNode(true); const hr = c.querySelector('thead tr'); if(hr) hr.removeChild(hr.lastElementChild); c.querySelectorAll('tbody tr').forEach(r => r.removeChild(r.lastElementChild)); const p = document.getElementById('print-area'); p.innerHTML = `<div class="text-center mb-4"><h3>LOGISTICS HUB | ДСНС</h3><h5>${tit}</h5><p class="text-muted small">Згенеровано: ${new Date().toLocaleString()}</p></div>`; p.appendChild(c); window.print(); setTimeout(() => { p.innerHTML = ''; }, 1000); }

// === РЕЄСТРАЦІЯ І ПАРОЛІ ===
function openForgotModal() { new bootstrap.Modal(document.getElementById('forgotPassModal')).show(); }
function sendRecoveryRequest(e) { e.preventDefault(); const b = e.target.querySelector('button[type="submit"]'), o = b.innerHTML; b.disabled = true; b.innerHTML = '<span class="spinner-border spinner-border-sm"></span>...'; fetch('/api/recover', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login: document.getElementById('recLogin').value, phone: document.getElementById('recPhone').value, msg: document.getElementById('recMsg').value }) }).then(() => { b.disabled = false; b.innerHTML = o; bootstrap.Modal.getInstance(document.getElementById('forgotPassModal')).hide(); alert("Заявку відправлено!"); document.getElementById('recLogin').value = ""; document.getElementById('recPhone').value = ""; document.getElementById('recMsg').value = ""; }); }
function openRegModal() { const s = document.getElementById('regLoginSelect'); s.innerHTML = '<option value="" selected disabled>Завантаження...</option>'; fetch('/api/units').then(r => r.json()).then(l => { let o = '<option value="" selected disabled>Оберіть зі списку...</option>'; l.forEach(x => { o += `<option value="${x}">${x}</option>`; }); o += `<option value="NEW_REQUEST" class="fw-bold text-primary">+ Подати запит на додавання</option>`; s.innerHTML = o; }); new bootstrap.Modal(document.getElementById('regModal')).show(); }
function checkRegSelect(s) { const b = document.getElementById('newRegBlock'); if (s.value === 'NEW_REQUEST') { b.classList.remove('d-none'); document.getElementById('regPassBlock').classList.add('d-none'); } else { b.classList.add('d-none'); document.getElementById('regPassBlock').classList.remove('d-none'); } }
function submitRegistration(e) { e.preventDefault(); const b = e.target.querySelector('button[type="submit"]'), o = b.innerHTML, sV = document.getElementById('regLoginSelect').value, isN = (sV === 'NEW_REQUEST'), lV = isN ? document.getElementById('regNewName').value : sV, pV = isN ? "(Створить адмін)" : document.getElementById('regPass').value; if (!lV || (!isN && !pV)) { alert("Заповніть всі поля!"); return; } b.disabled = true; b.innerHTML = '<span class="spinner-border spinner-border-sm"></span>...'; fetch('/api/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ isNewRequest: isN, login: lV, password: isN ? "" : pV, name: document.getElementById('regName').value, phone: document.getElementById('regPhone').value, email: document.getElementById('regEmail').value }) }).then(r => r.json()).then(res => { b.disabled = false; b.innerHTML = o; if (res.success) { bootstrap.Modal.getInstance(document.getElementById('regModal')).hide(); e.target.reset(); if (isN) alert(res.message); else { document.getElementById('successLoginDisplay').innerText = lV; document.getElementById('successPassDisplay').innerText = pV; new bootstrap.Modal(document.getElementById('regSuccessModal')).show(); } document.getElementById('newRegBlock').classList.add('d-none'); document.getElementById('regPassBlock').classList.remove('d-none'); } else alert("Помилка: " + res.message); }); }

// === ДОПОМІЖНІ ТА КАРТА ===
function showMainView(){ document.getElementById('dashboard-view').classList.add('d-none'); document.getElementById('main-view').classList.remove('d-none'); }
function showDashboard(){ document.getElementById('main-view').classList.add('d-none'); document.getElementById('dashboard-view').classList.remove('d-none'); updateMapWidget(); if(typeof initMap === 'function') setTimeout(initMap, 200); }
function goToMapRoute(id){ showDashboard(); setTimeout(()=>{ toggleMissionsPanel(true); if(typeof drawSingleRoute==='function'){ drawSingleRoute(id); } }, 500); }

function initMap() { if(map) { map.invalidateSize(); return; } map = L.map('map', { center: [49.0, 31.0], zoom: 6 }); L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png').addTo(map); markersLayer = L.markerClusterGroup({ showCoverageOnHover: false, maxClusterRadius: 40 }); map.addLayer(markersLayer); routeLayer = L.layerGroup().addTo(map); renderUnitMarkers('Total'); }
function toggleAvailabilityMode() { if(!map) return; filterMapByCategory('Total'); updateMapWidget(); }
function filterMapByCategory(c) { currentFilter = c; document.querySelectorAll('.stat-box').forEach(el => el.classList.remove('active')); let bId = 'btnMapTotal'; if(c === 'Busy') bId = 'btnMapBusy'; if(c === 'Free') bId = 'btnMapFree'; if(c === 'Repair') bId = 'btnMapRepair'; const btn = document.getElementById(bId); if(btn) btn.classList.add('active'); renderUnitMarkers(c); }
function renderUnitMarkers(f = 'Total') {
  clearMapUI(); if(!markersLayer) return;
  [...new Set(DB.map(v => v.unit))].forEach(uN => {
      const c = cityCoords[uN]; if(!c) return; 
      const uV = DB.filter(v => v.unit === uN), s = { total: uV.length, busy: uV.filter(v => v.status.includes('Залучен')).length, free: uV.filter(v => !v.status.includes('Залучен') && v.condition.includes('Справна')).length, repair: uV.filter(v => v.condition.toLowerCase().includes('ремонт')).length };
      let sM = false; if (f === 'Total') sM = true; else if (f === 'Busy' && s.busy > 0) sM = true; else if (f === 'Free' && s.free > 0) sM = true; else if (f === 'Repair' && s.repair > 0) sM = true; if (!sM) return;
      const sUN = uN.replace(/"/g, '&quot;');
      const pC = `<div style="min-width: 220px;"><div class="unit-popup-header"><i class="bi bi-building"></i> ${uN}</div><div class="unit-stat-row" onclick="openUnitCategoryList('${sUN}', 'Total')"><span class="text-muted">Всього</span><span class="stat-badge">${s.total}</span></div><div class="unit-stat-row" onclick="openUnitCategoryList('${sUN}', 'Busy')"><span class="text-danger">Залучено</span><span class="stat-badge">${s.busy}</span></div><div class="unit-stat-row" onclick="openUnitCategoryList('${sUN}', 'Free')"><span class="text-success">Вільні</span><span class="stat-badge">${s.free}</span></div><div class="unit-stat-row" onclick="openUnitCategoryList('${sUN}', 'Repair')"><span class="text-warning">Ремонт</span><span class="stat-badge">${s.repair}</span></div></div>`;
      let mC = 'bg-primary'; if(f === 'Busy') mC = 'bg-danger'; if(f === 'Free') mC = 'bg-success'; if(f === 'Repair') mC = 'bg-warning text-dark border-dark';
      L.marker(c, { icon: L.divIcon({ className: '', html: `<div class="map-marker-pin ${mC} text-white border-white"><i class="bi bi-shield-fill"></i></div>`, iconSize: [40, 40], iconAnchor: [20, 20], popupAnchor: [0, -20] }) }).bindPopup(pC).bindTooltip(`<b>${uN}</b><br><small>${f === 'Total' ? '' : f}</small>`, {direction: 'top', offset: [0, -20]}).addTo(markersLayer);
  });
}
function openUnitCategoryList(uN, c) {
    map.closePopup(); const mE = document.getElementById('activeMissionsModal'), cE = document.getElementById('activeMissionsList'), tE = document.querySelector('#activeMissionsModal .modal-header h5'), cN = { 'Total': 'Весь автопарк', 'Busy': 'Залучена техніка', 'Free': 'Вільна техніка', 'Repair': 'Техніка в ремонті' };
    tE.innerHTML = `<div class="d-flex flex-column"><span class="fw-bold text-dark fs-6">${uN}</span><span class="small text-muted text-uppercase mt-1" style="font-size: 0.75rem;">${cN[c] || c}</span></div>`; cE.innerHTML = "";
    const vh = DB.filter(v => { if (v.unit !== uN) return false; if (c === 'Busy') return v.status.includes('Залучен'); if (c === 'Free') return !v.status.includes('Залучен') && v.condition.includes('Справна'); if (c === 'Repair') return v.condition.toLowerCase().includes('ремонт'); return true; });
    if (vh.length === 0) cE.innerHTML = `<div class='text-center p-5 text-muted opacity-50'>Список порожній</div>`; else vh.forEach(v => { let a = `openDetail('${v.id}')`, b = `<span class="badge bg-secondary">Штат</span>`; if (c === 'Busy') { a = `openDeploymentInfo('${v.id}')`; b = `<span class="badge bg-danger">В дорозі</span>`; } else if (c === 'Repair') { a = `openRepairInfo('${v.id}')`; b = `<span class="badge bg-warning text-dark">Ремонт</span>`; } else if (v.condition.includes('Справна')) b = `<span class="badge bg-success">Вільна</span>`; cE.innerHTML += `<div class="col-12" onclick="${a}"><div class="card border-0 shadow-sm mb-2 hover-card"><div class="card-body p-3 d-flex justify-content-between align-items-center"><div class="d-flex align-items-center gap-3"><div class="rounded-circle bg-light border d-flex align-items-center justify-content-center" style="width: 45px; height: 45px;"><i class="bi bi-truck fs-5 text-dark"></i></div><div><div class="fw-bold text-dark" style="font-size: 1.1rem;">${v.plate}</div><div class="text-muted small text-uppercase fw-bold" style="font-size: 0.7rem;">${v.makeModel}</div></div></div><div class="text-end">${b}</div></div></div></div>`; });
    new bootstrap.Modal(mE).show();
}
function updateMapWidget() { if(document.getElementById('mapStatTotal')) document.getElementById('mapStatTotal').innerText = DB.length; if(document.getElementById('mapStatBusy')) document.getElementById('mapStatBusy').innerText = DB.filter(x => x.status.includes('Залучен')).length; if(document.getElementById('mapStatFree')) document.getElementById('mapStatFree').innerText = DB.filter(x => !x.status.includes('Залучен') && x.condition.includes('Справна')).length; if(document.getElementById('mapStatRepair')) document.getElementById('mapStatRepair').innerText = DB.filter(x => x.condition.toLowerCase().includes('ремонт')).length; }
function toggleMissionsPanel(s) { const p = document.getElementById('panel-missions'); if(s) { p.classList.remove('d-none'); renderMissionListInSidebar(); if(markersLayer) markersLayer.clearLayers(); } else { p.classList.add('d-none'); toggleAvailabilityMode(); if(routeLayer) routeLayer.clearLayers(); if(singleRouteControl) { map.removeControl(singleRouteControl); singleRouteControl = null; } } }
function renderMissionListInSidebar() {
    const l = document.getElementById('mapActiveMissionsList'); l.innerHTML = ""; const a = DB.filter(v => v.status.includes('Залучен') && v.mission);
    if(a.length === 0) { l.innerHTML = `<div class="p-4 text-center text-muted">Немає виїздів</div>`; return; }
    a.forEach(v => { l.innerHTML += `<div class="mission-item" onclick="drawSingleRoute('${v.id}')"><div class="d-flex justify-content-between align-items-center mb-1"><span class="fw-bold text-dark"><i class="bi bi-truck text-danger me-2"></i>${v.plate}</span><small class="text-muted">${v.makeModel}</small></div><div class="small d-flex align-items-center text-secondary"><span class="text-truncate" style="max-width: 100px;">${v.mission.from}</span><i class="bi bi-arrow-right mx-2 text-danger"></i><span class="text-truncate" style="max-width: 100px;">${v.mission.to}</span></div></div>`; });
}
function drawSingleRoute(id) {
    const v = DB.find(x => String(x.id) === String(id)); 
    if (!v || !v.mission) return; 
    const s = cityCoords[v.mission.from], e = cityCoords[v.mission.to]; 
    if (!s || !e) { showCustomAlert("Помилка", "Не знайдено координат для цього маршруту!", "warning"); return; }
    
    if(routeLayer) routeLayer.clearLayers(); 
    if(singleRouteControl) { map.removeControl(singleRouteControl); singleRouteControl = null; }
    
    if (L.Routing) {
        singleRouteControl = L.Routing.control({ 
            waypoints: [L.latLng(s[0], s[1]), L.latLng(e[0], e[1])], 
            lineOptions: { styles: [{color: '#0d6efd', opacity: 0.8, weight: 6, dashArray: '10, 10'}] }, 
            createMarker: function(i, wp) { 
                return L.marker(wp.latLng, { icon: L.divIcon({className:'', html:`<div class="map-marker-pin ${i===0?'marker-blue':'marker-green'}">${i===0?'<i class="bi bi-geo-alt-fill"></i>':'<i class="bi bi-flag-fill"></i>'}</div>`, iconSize:[40,40], iconAnchor:[20,40]}) }); 
            }, 
            addWaypoints: false, draggableWaypoints: false, fitSelectedRoutes: true, show: false 
        }).on('routesfound', function(e) {
            const coords = e.routes[0].coordinates; // Всі точки маршруту
            
            // Створюємо іконку вантажівки
            const truckIcon = L.divIcon({ 
                className: '', 
                html: `<div id="moving-truck-${v.id}" class="map-moving-truck">
                          <div class="back"></div>
                          <div class="front"><div class="window"></div></div>
                       </div>`, 
                iconSize: [86, 41], iconAnchor: [43, 20], popupAnchor: [0, -20] 
            });
            
            const movingMarker = L.marker([coords[0].lat, coords[0].lng], { icon: truckIcon }).addTo(routeLayer);
            
            // Додаємо кнопку "Деталі виїзду" в попап
            movingMarker.bindPopup(`
                <div class="text-center p-2" style="min-width: 180px;">
                    <h6 class="fw-bold text-danger mb-1"><i class="bi bi-truck"></i> ${v.plate}</h6>
                    <p class="small text-muted mb-3">${v.mission.from} <i class="bi bi-arrow-right"></i> ${v.mission.to}</p>
                    <button class="btn btn-sm btn-primary w-100 fw-bold shadow-sm" onclick="openDeploymentInfo('${v.id}')">
                        <i class="bi bi-list-columns me-1"></i> Деталі виїзду
                    </button>
                </div>
            `);

            // Анімація руху
            let i = 0;
            function move() {
                if(!singleRouteControl) return; // Якщо користувач закрив маршрут - зупиняємо
                if (i < coords.length) {
                    movingMarker.setLatLng([coords[i].lat, coords[i].lng]);
                    
                    // Віддзеркалюємо машинку в залежності від напрямку (Захід/Схід)
                    if (i < coords.length - 1) {
                        const truckEl = document.getElementById(`moving-truck-${v.id}`);
                        if(truckEl) {
                            const lngDiff = coords[i+1].lng - coords[i].lng;
                            // Якщо їде вліво (на захід), розвертаємо її
                            if(lngDiff < 0) truckEl.style.transform = "scaleX(-1) scale(0.6)";
                            else truckEl.style.transform = "scaleX(1) scale(0.6)";
                        }
                    }
                    
                    i++;
                    setTimeout(move, 40); // 40мс - швидкість руху (менше = швидше)
                } else {
                    // Коли доїхала, починаємо спочатку через 2 секунди
                    i = 0;
                    setTimeout(move, 2000);
                }
            }
            move();
            
        }).addTo(map);
    }
}
function clearMapUI() { if(markersLayer) markersLayer.clearLayers(); if(routeLayer) routeLayer.clearLayers(); if(singleRouteControl) { map.removeControl(singleRouteControl); singleRouteControl = null; } }
function openPrintModal() { new bootstrap.Modal(document.getElementById('printModal')).show(); }
function printDocument() { window.print(); }
// === EXCEL ІМПОРТ / ЕКСПОРТ ===
function exportExcel() {
    window.location.href = '/api/excel/export'; 
}

function importExcel(input) {
    if (!input.files || input.files.length === 0) return;
    const file = input.files[0];
    
    const formData = new FormData();
    formData.append('excelFile', file);
    
    showCustomAlert("Завантаження...", "Обробка Excel файлу. Будь ласка, зачекайте.", "info");
    
    fetch('/api/excel/import', { method: 'POST', body: formData })
    .then(r => r.json()).then(res => {
        
        // ЖОРСТКА ЗАЧИСТКА ЗАВИСЛИХ СІРИХ ЕКРАНІВ
        document.querySelectorAll('.modal-backdrop').forEach(el => el.remove());
        document.body.classList.remove('modal-open');
        document.body.style.paddingRight = '';
        
        if(res.success) {
            // Викликаємо вікно успіху з невеличкою затримкою, щоб попереднє встигло закритись
            setTimeout(() => {
                showCustomAlert("Успіх!", `Імпортовано/Оновлено автомобілів: <b>${res.count}</b>`, "success");
            }, 300);
            loadData(); // Оновлюємо таблицю
        } else {
            setTimeout(() => {
                showCustomAlert("Помилка", res.message, "warning");
            }, 300);
        }
        input.value = ''; // Очищаємо інпут
    }).catch(err => {
        document.querySelectorAll('.modal-backdrop').forEach(el => el.remove());
        document.body.classList.remove('modal-open');
        setTimeout(() => { showCustomAlert("Помилка", "Сталася помилка з'єднання з сервером.", "warning"); }, 300);
    });
}

// === ДАШБОРД АНАЛІТИКИ (Chart.js) ===
let chartCond, chartStat, chartUn;

function showAnalytics() {
    document.getElementById('main-view').classList.add('d-none');
    document.getElementById('dashboard-view').classList.add('d-none');
    document.getElementById('analytics-view').classList.remove('d-none');
    renderCharts();
}

// Переписуємо функції перемикання екранів, щоб ховати аналітику
function showMainView(){ 
    document.getElementById('dashboard-view').classList.add('d-none'); 
    document.getElementById('analytics-view').classList.add('d-none'); 
    document.getElementById('main-view').classList.remove('d-none'); 
}
function showDashboard(){ 
    document.getElementById('main-view').classList.add('d-none'); 
    document.getElementById('analytics-view').classList.add('d-none'); 
    document.getElementById('dashboard-view').classList.remove('d-none'); 
    updateMapWidget(); if(typeof initMap === 'function') setTimeout(initMap, 200); 
}

function renderCharts() {
    // Збираємо дані з нашої змінної DB
    const condData = { 'Справна':0, 'В ремонті':0, 'Потребує списання':0 };
    const statData = { 'Вільні':0, 'Залучені':0 };
    const unitData = {};

    DB.forEach(v => {
        // Стан
        if(v.condition.includes('Справна')) condData['Справна']++;
        else if(v.condition.includes('ремонт')) condData['В ремонті']++;
        else condData['Потребує списання']++;
        
        // Статус (рахуємо залученість тільки для справних)
        if(v.condition.includes('Справна') || v.status.includes('Залучен')) {
            if(v.status.includes('Залучен')) statData['Залучені']++;
            else statData['Вільні']++;
        }
        
        // Підрозділи
        unitData[v.unit] = (unitData[v.unit] || 0) + 1;
    });

    // Знищуємо старі графіки, якщо вони були
    if(chartCond) chartCond.destroy();
    if(chartStat) chartStat.destroy();
    if(chartUn) chartUn.destroy();

    // 1. Графік Стан (Pie)
    chartCond = new Chart(document.getElementById('chartCondition'), {
        type: 'pie',
        data: {
            labels: Object.keys(condData),
            datasets: [{ data: Object.values(condData), backgroundColor: ['#198754', '#ffc107', '#212529'] }]
        }
    });

    // 2. Графік Залученість (Doughnut)
    chartStat = new Chart(document.getElementById('chartStatus'), {
        type: 'doughnut',
        data: {
            labels: Object.keys(statData),
            datasets: [{ data: Object.values(statData), backgroundColor: ['#0d6efd', '#dc3545'] }]
        },
        options: { cutout: '70%' } // Робимо "кільце" тоншим
    });

    // 3. Графік Підрозділи (Bar)
    chartUn = new Chart(document.getElementById('chartUnits'), {
        type: 'bar',
        data: {
            labels: Object.keys(unitData),
            datasets: [{ label: 'Кількість ТЗ', data: Object.values(unitData), backgroundColor: '#0dcaf0', borderRadius: 5 }]
        },
        options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } }
    });
}
// === ВІДНОВЛЕНА ФУНКЦІЯ: СПИСОК АКТИВНИХ ЗАЛУЧЕНЬ ===
function openActiveMissionsModal() {
    const m = new bootstrap.Modal(document.getElementById('activeMissionsModal'));
    const list = document.getElementById('activeMissionsList');
    list.innerHTML = "";
    
    // Фільтруємо машини, які зараз у дорозі
    const active = DB.filter(v => v.status.includes('Залучен') && v.mission);
    
    if (active.length === 0) {
        list.innerHTML = `<div class='text-center p-5 text-muted'><i class="bi bi-check-circle fs-1 text-success opacity-50 mb-3 d-block"></i>На даний момент активних виїздів немає</div>`;
    } else {
        active.forEach(v => {
            list.innerHTML += `
            <div class="col-12">
                <div class="card border-0 shadow-sm h-100 position-relative overflow-hidden hover-scale">
                    <div class="card-body p-3">
                        <div class="d-flex align-items-center justify-content-between mb-3">
                            <div class="d-flex align-items-center">
                                <div class="bg-danger text-white rounded-circle p-2 me-3 d-flex align-items-center justify-content-center" style="width:40px; height:40px;"><i class="bi bi-truck"></i></div>
                                <div><div class="fw-bold fs-5">${v.plate}</div><div class="small text-muted">${v.makeModel}</div></div>
                            </div>
                            <button class="btn btn-sm btn-outline-dark rounded-pill px-3 fw-bold" onclick="openFinishDeployModal('${v.id}')"><i class="bi bi-flag-fill me-1"></i> Завершити</button>
                        </div>
                        <div class="bg-light rounded p-3 mb-2 d-flex align-items-center justify-content-between">
                            <div class="text-truncate" style="max-width: 40%;">
                                <div class="small text-muted text-uppercase fw-bold" style="font-size: 0.7rem">Звідки</div>
                                <div class="fw-bold text-dark">${v.mission.from}</div>
                            </div>
                            <div class="text-center px-2">
                                <i class="bi bi-arrow-right text-danger fs-5"></i>
                                <div class="badge bg-white text-danger border mt-1" style="font-size: 0.65rem">${v.mission.date}</div>
                            </div>
                            <div class="text-end text-truncate" style="max-width: 40%;">
                                <div class="small text-muted text-uppercase fw-bold" style="font-size: 0.7rem">Куди</div>
                                <div class="fw-bold text-dark">${v.mission.to}</div>
                            </div>
                        </div>
                        <div class="d-flex align-items-center small text-muted">
                            <i class="bi bi-box-seam me-2"></i><span class="text-truncate">${v.mission.cargo || "Вантаж не вказано"}</span>
                        </div>
                    </div>
                    <div class="position-absolute top-0 start-0 h-100 bg-danger" style="width: 4px;"></div>
                </div>
            </div>`;
        });
    }
    m.show();
}