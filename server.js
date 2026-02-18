const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');
const path = require('path');
const multer = require('multer');
const xlsx = require('xlsx');

const app = express();
const PORT = 3000;
const upload = multer({ dest: 'uploads/' });

app.use(cors());
app.use(express.json());
// Сервер шукає фронтенд у папці public
app.use(express.static(path.join(__dirname, 'public')));

let isMaintenance = false;

// === БАЗА ДАНИХ ===
const db = new sqlite3.Database('./database.db', (err) => {
    if (err) console.error(err.message);
    else { console.log('✅ База даних SQLite підключена.'); createTables(); }
});

function createTables() {
    db.serialize(() => {
        // Таблиця користувачів (email залишили про всяк випадок, але він не обов'язковий)
        db.run(`CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, login TEXT UNIQUE, password TEXT, role TEXT, unit TEXT, fullName TEXT, email TEXT, phone TEXT, verified BOOLEAN, lastUpdate DATETIME)`);
        
        // Створюємо Адміна за замовчуванням
        db.run(`INSERT OR IGNORE INTO users (login, password, role, unit, fullName, verified) VALUES ('admin', 'admin123', 'admin', 'All', 'Головний Адміністратор', 1)`);
        
        // Таблиця техніки (з усіма деталями)
        db.run(`CREATE TABLE IF NOT EXISTS vehicles (
            id TEXT PRIMARY KEY, makeModel TEXT, plate TEXT, category TEXT, unit TEXT, 
            status TEXT DEFAULT 'Штат', condition TEXT DEFAULT 'Справна', pairedWith TEXT,
            isPyrotechnic TEXT, pairedModel TEXT, details TEXT
        )`);

        // Таблиці для роботи системи
        db.run(`CREATE TABLE IF NOT EXISTS deployments (id TEXT PRIMARY KEY, tractorId TEXT, trailerId TEXT, fromLoc TEXT, toLoc TEXT, cargo TEXT, doc TEXT, date TEXT, returnDate TEXT, status TEXT DEFAULT 'Active')`);
        db.run(`CREATE TABLE IF NOT EXISTS repairs (id TEXT PRIMARY KEY, vehicleId TEXT, reason TEXT, dateStart TEXT, estDate TEXT, dateEnd TEXT, status TEXT DEFAULT 'Active')`);
        db.run(`CREATE TABLE IF NOT EXISTS relations (mainId TEXT, slaveId TEXT, date TEXT)`);
        db.run(`CREATE TABLE IF NOT EXISTS logs (id INTEGER PRIMARY KEY AUTOINCREMENT, timestamp DATETIME DEFAULT CURRENT_TIMESTAMP, user TEXT, action TEXT, details TEXT)`);
    });
}

// === 1. ЛОГІН (ПРОСТИЙ І НАДІЙНИЙ) ===
app.post('/api/login', (req, res) => {
    const { login, password } = req.body;
    db.get(`SELECT * FROM users WHERE login = ? AND password = ?`, [login, password], (err, user) => {
        if (err || !user) return res.json({ error: true, message: "Невірний логін або пароль" });
        
        // Перевірка на підтвердження (окрім адміна)
        if (!user.verified && user.role !== 'admin') {
            return res.json({ error: true, message: "Очікуйте підтвердження адміністратора." });
        }
        
        // Перевірка тех. робіт
        if (isMaintenance && user.role !== 'admin') {
            return res.json({ error: true, message: "Система на технічному обслуговуванні." });
        }

        // Успішний вхід - одразу повертаємо дані (без кодів на пошту)
        if (user.role === 'admin') {
            db.get(`SELECT COUNT(*) as count FROM users WHERE verified = 0`, [], (err, row1) => {
                db.get(`SELECT COUNT(*) as count FROM logs WHERE action = 'RECOVERY'`, [], (err, row2) => {
                    res.json({ 
                        error: false, 
                        role: user.role, 
                        unit: user.unit, 
                        name: user.fullName || user.login, 
                        maintenance: isMaintenance, 
                        pendingUsers: row1?.count || 0, 
                        pendingRecoveries: row2?.count || 0 
                    });
                });
            });
        } else {
            res.json({ 
                error: false, 
                role: user.role, 
                unit: user.unit, 
                name: user.fullName || user.login, 
                maintenance: isMaintenance 
            });
        }
    });
});

// === 2. ОСНОВНІ ДАНІ (ТЕХНІКА) ===
app.get('/api/data', (req, res) => {
    let query = 'SELECT * FROM vehicles';
    let params = [];
    
    // Фільтрація по підрозділу (якщо не адмін або обрано конкретний)
    if (req.query.unit && req.query.unit !== 'All') {
        query += ' WHERE unit = ?';
        params.push(req.query.unit);
    }

    db.all(query, params, (err, vehicles) => {
        if(err) return res.json({ vehicles: [], coords: {}, locations: [] });

        // Підтягуємо активні виїзди, ремонти та зчеплення
        db.all(`SELECT * FROM deployments WHERE status = 'Active'`, [], (err, deps) => {
            db.all(`SELECT * FROM repairs WHERE status = 'Active'`, [], (err, reps) => {
                db.all(`SELECT * FROM relations`, [], (err, rels) => {
                    
                    // Створюємо мапи для швидкого пошуку
                    const activeMissions = {};
                    deps.forEach(d => {
                        const m = { id: d.id, from: d.fromLoc, to: d.toLoc, cargo: d.cargo, doc: d.doc, date: d.date, returnDate: d.returnDate };
                        if(d.tractorId) activeMissions[d.tractorId] = m;
                        if(d.trailerId) activeMissions[d.trailerId] = m;
                    });

                    const activeRepairs = {};
                    reps.forEach(r => {
                        activeRepairs[r.vehicleId] = { id: r.id, reason: r.reason, dateStart: r.dateStart, estEnd: r.estDate };
                    });

                    // Формуємо фінальний список техніки
                    const result = vehicles.map(v => {
                        let status = v.status;
                        let condition = v.condition;
                        
                        // Автоматичні статуси
                        if (activeMissions[v.id]) status = "Залучений";
                        if (activeRepairs[v.id]) condition = "В ремонті";
                        
                        // Зчеплення
                        const rel = rels.find(r => r.mainId === v.id || r.slaveId === v.id);
                        let pairedWith = rel ? (rel.mainId === v.id ? rel.slaveId : rel.mainId) : null;

                        return { 
                            ...v, 
                            status, 
                            condition, 
                            pairedWith, 
                            mission: activeMissions[v.id] || null, 
                            repair: activeRepairs[v.id] || null 
                        };
                    });

                    // Координати (можна розширити список міст)
                    const cityCoordsDB = { "Київ": [50.45, 30.52], "Львів": [49.84, 24.02], "Дніпро": [48.46, 35.04], "Одеса": [46.48, 30.72], "Харків": [49.99, 36.23] };
                    
                    res.json({ vehicles: result, coords: cityCoordsDB, locations: Object.keys(cityCoordsDB) });
                });
            });
        });
    });
});

// === 3. ОПЕРАЦІЇ З ТЕХНІКОЮ ===
app.post('/api/vehicles/update', (req, res) => { 
    db.run(`UPDATE vehicles SET condition = ?, status = ?, unit = ? WHERE id = ?`, 
    [req.body.condition, req.body.status, req.body.unit, req.body.id], 
    err => res.json({ success: !err })); 
});

// === 4. ВИЇЗДИ (DEPLOYMENTS) ===
app.post('/api/deployments/create', (req, res) => { 
    const d = req.body; 
    db.run(`INSERT INTO deployments (id, tractorId, trailerId, fromLoc, toLoc, cargo, doc, date, returnDate, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active')`, 
    ['DEP-'+Date.now(), d.tractorID, d.trailerID, d.from, d.to, d.cargo, d.doc, d.date, d.returnDate], 
    err => res.json({ success: !err })); 
});

app.post('/api/deployments/finish', (req, res) => { 
    db.run(`UPDATE deployments SET status = 'Completed' WHERE (tractorId = ? OR trailerId = ?) AND status = 'Active'`, 
    [req.body.vehicleId, req.body.vehicleId], 
    err => res.json({ success: !err })); 
});

// === 5. РЕМОНТИ (REPAIRS) ===
app.post('/api/repairs/create', (req, res) => { 
    const r = req.body; 
    db.run(`INSERT INTO repairs (id, vehicleId, reason, dateStart, estDate, dateEnd, status) VALUES (?, ?, ?, ?, ?, '', 'Active')`, 
    ['REP-'+Date.now(), r.id, r.reason, r.date, r.est], 
    err => res.json({ success: !err })); 
});

app.post('/api/repairs/finish', (req, res) => { 
    const d = new Date().toISOString().split('T')[0]; 
    db.run(`UPDATE repairs SET status = 'Completed', dateEnd = ? WHERE vehicleId = ? AND status = 'Active'`, 
    [d, req.body.vehicleId], 
    err => { 
        db.run(`UPDATE vehicles SET condition = 'Справна' WHERE id = ?`, [req.body.vehicleId], () => res.json({ success: true })); 
    }); 
});

// === 6. ЗЧЕПЛЕННЯ (RELATIONS) ===
app.post('/api/relations/create', (req, res) => { 
    const { mainId, slaveId } = req.body; 
    // Спочатку видаляємо старі зв'язки для цих машин
    db.run(`DELETE FROM relations WHERE mainId = ? OR slaveId = ? OR mainId = ? OR slaveId = ?`, 
    [mainId, mainId, slaveId, slaveId], 
    () => { 
        db.run(`INSERT INTO relations (mainId, slaveId, date) VALUES (?, ?, ?)`, 
        [mainId, slaveId, new Date().toISOString().split('T')[0]], 
        err => res.json({ success: !err })); 
    }); 
});

app.post('/api/relations/delete', (req, res) => { 
    db.run(`DELETE FROM relations WHERE mainId = ? OR slaveId = ?`, 
    [req.body.id, req.body.id], 
    err => res.json({ success: !err })); 
});

// === 7. КОРИСТУВАЧІ ТА АДМІНКА ===
app.get('/api/users', (req, res) => { 
    db.all(`SELECT id as row, login, password, role, unit, fullName, email, verified, phone FROM users`, [], (err, rows) => { 
        res.json((rows || []).map(u => ({...u, verified: u.verified === 1}))); 
    }); 
});

app.post('/api/users/add', (req, res) => { 
    db.run(`INSERT INTO users (login, password, role, unit, fullName, phone, verified) VALUES (?, ?, 'user', ?, ?, ?, 1)`, 
    [req.body.login, req.body.password, req.body.unit, req.body.fullName, req.body.phone], 
    err => res.json({ success: !err })); 
});

app.post('/api/users/edit', (req, res) => { 
    db.run(`UPDATE users SET password = ?, unit = ?, fullName = ?, phone = ? WHERE id = ?`, 
    [req.body.password, req.body.unit, req.body.fullName, req.body.phone, req.body.row], 
    err => res.json({ success: !err })); 
});

app.post('/api/users/delete', (req, res) => { 
    db.run(`DELETE FROM users WHERE id = ?`, [req.body.row], err => res.json({ success: !err })); 
});

app.post('/api/users/verify', (req, res) => { 
    db.run(`UPDATE users SET verified = ? WHERE id = ?`, [req.body.status ? 1 : 0, req.body.row], err => res.json({ success: !err })); 
});

app.post('/api/register', (req, res) => { 
    const { login, password, name, phone, email } = req.body;
    db.run(`INSERT INTO users (login, password, role, unit, fullName, email, phone, verified) VALUES (?, ?, 'user', ?, ?, ?, ?, 0)`, 
    [login, password, login, name, email, phone], 
    err => { res.json({ success: !err, message: "Запит надіслано" }); }); 
});

// === 8. СИСТЕМНІ (Логи, Історія, Оновлення) ===
app.post('/api/updates/register', (req, res) => { 
    const now = new Date(); 
    db.run(`UPDATE users SET lastUpdate = ? WHERE login = ?`, [now.toISOString(), req.body.login], err => { 
        res.json({ success: !err, time: now.toLocaleTimeString('uk-UA', {hour: '2-digit', minute:'2-digit'}) }); 
    }); 
});

app.get('/api/updates/stats', (req, res) => { db.all(`SELECT login, fullName as name, lastUpdate FROM users WHERE role != 'admin'`, [], (err, rows) => res.json(rows || [])); });
app.get('/api/logs', (req, res) => { db.all(`SELECT timestamp as time, user, action, details FROM logs ORDER BY id DESC LIMIT 100`, [], (err, rows) => res.json(rows || [])); });
app.get('/api/history/deployments', (req, res) => { db.all(`SELECT id, tractorId as tractor, trailerId as trailer, fromLoc as 'from', toLoc as 'to', cargo, doc, date FROM deployments WHERE status = 'Completed' ORDER BY rowid DESC LIMIT 100`, [], (err, rows) => res.json(rows || [])); });
app.get('/api/history/repairs', (req, res) => { db.all(`SELECT id, vehicleId as vehicle, reason, dateStart as start, dateEnd as 'end' FROM repairs WHERE status = 'Completed' ORDER BY rowid DESC LIMIT 100`, [], (err, rows) => res.json(rows || [])); });
app.get('/api/units', (req, res) => { db.all(`SELECT DISTINCT login FROM users WHERE role != 'admin'`, [], (err, rows) => res.json(rows ? rows.map(r => r.login) : [])); });
app.post('/api/maintenance', (req, res) => { isMaintenance = req.body.status; res.json({ success: true, status: isMaintenance }); });
app.post('/api/profile/update', (req, res) => { db.run(`UPDATE users SET password = ?, fullName = ? WHERE login = ?`, [req.body.password, req.body.name, req.body.login], err => res.json({ success: !err })); });
app.post('/api/recover', (req, res) => { db.run(`INSERT INTO logs (user, action, details) VALUES (?, 'RECOVERY', ?)`, [req.body.login, `Телефон: ${req.body.phone}. Примітка: ${req.body.msg}`]); res.json({ success: true }); });

// === 9. EXCEL ІМПОРТ / ЕКСПОРТ ===
app.get('/api/excel/export', (req, res) => {
    db.all(`SELECT * FROM vehicles`, [], (err, rows) => {
        if (err) return res.status(500).send("Помилка БД");
        const ws = xlsx.utils.json_to_sheet(rows);
        const wb = xlsx.utils.book_new(); xlsx.utils.book_append_sheet(wb, ws, "Vehicles");
        const buf = xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });
        res.setHeader('Content-Disposition', 'attachment; filename="logistics_db.xlsx"');
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.send(buf);
    });
});

app.post('/api/excel/import', upload.single('excelFile'), (req, res) => {
    if (!req.file) return res.json({ success: false, message: "Файл не отримано" });
    try {
        const wb = xlsx.readFile(req.file.path);
        const ws = wb.Sheets[wb.SheetNames[0]];
        const data = xlsx.utils.sheet_to_json(ws);
        
        db.serialize(() => {
            db.run('BEGIN TRANSACTION');
            const stmt = db.prepare(`INSERT OR REPLACE INTO vehicles (id, makeModel, plate, category, unit, status, condition, isPyrotechnic, pairedModel, details) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
            let count = 0;
            data.forEach(row => {
                const plate = row['Державний номерний знак'] || row['plate'];
                if(plate) { 
                    const id = row['ID'] || row['id'] || ('V-' + Date.now() + Math.random().toString().slice(2,7));
                    const makeModel = row['makeModel'] || `${row['Марка'] || ''} ${row['Модель автомобіля'] || ''}`.trim() || 'Невідомо';
                    const detailsObj = { ...row };
                    
                    // Чистимо зайве, щоб не дублювати в деталях
                    ['ID', 'id', 'Державний номерний знак', 'plate', 'Підрозділ', 'unit', 'Перебування в штаті', 'status', 'Технічний стан', 'condition'].forEach(k => delete detailsObj[k]);
                    
                    stmt.run([
                        id, 
                        makeModel, 
                        plate, 
                        row['Тип транспорту']||'Інше', 
                        row['Підрозділ']||'Не вказано', 
                        row['Перебування в штаті']||'Штат', 
                        row['Технічний стан']||'Справна', 
                        row['Використовується піротехнічним підрозділом']||'', 
                        row['Марка та модель напівпричепа ']||row['pairedModel']||'', 
                        JSON.stringify(detailsObj)
                    ]);
                    count++;
                }
            });
            stmt.finalize();
            db.run('COMMIT', () => res.json({ success: true, count: count }));
        });
    } catch(e) { res.json({ success: false, message: "Помилка читання Excel: " + e.message }); }
});

// Запуск
app.listen(PORT, () => console.log(`🚀 Сервер: http://localhost:${PORT}`));