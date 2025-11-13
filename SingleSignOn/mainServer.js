const express = require('express');
const bodyParser = require('body-parser');
const session = require('express-session');
const SQLiteStore = require('connect-sqlite3')(session);
const passport = require('passport');
const LocalStrategy = require('passport-local').Strategy;
const crypto = require('crypto');
const path = require('path');
const sqlite3 = require('sqlite3').verbose();
const cron = require('node-cron');

const app = express();
const port = process.env.PORT || 3000;

// Инициализация SQLite и создание таблиц
const db = new sqlite3.Database('app.db');

// Создание таблиц
db.serialize(() => {
    db.run("PRAGMA foreign_keys = ON");

    // Таблица пользователей
    db.run(`
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE,
            password TEXT
        )
    `);

    // Таблица страниц
    db.run(`
        CREATE TABLE IF NOT EXISTS pages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT UNIQUE
        )
    `);

    // Таблица прав доступа
    db.run(`
        CREATE TABLE IF NOT EXISTS page_access (
            user_id INTEGER,
            page_id INTEGER,
            access INTEGER DEFAULT 0,
            PRIMARY KEY (user_id, page_id),
            FOREIGN KEY (user_id) REFERENCES users(id),
            FOREIGN KEY (page_id) REFERENCES pages(id)
        )
    `);

    // Таблица логов
    db.run(`
        CREATE TABLE IF NOT EXISTS logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER,
            page TEXT,
            action TEXT,
            status TEXT,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(user_id) REFERENCES users(id)
        )
    `);

    // Таблица данных календаря
    db.run(`
        CREATE TABLE IF NOT EXISTS calendar_data (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER,
            data TEXT,
            FOREIGN KEY(user_id) REFERENCES users(id)
        )
    `);

    // Таблица сессий с внешним ключом на users
    db.run(`
        CREATE TABLE IF NOT EXISTS sessions (
            session_id TEXT PRIMARY KEY,
            user_id INTEGER,
            expires DATETIME,
            data TEXT,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )
    `);

    // Добавление тестового пользователя
    const hashedPassword = crypto.createHash('sha256').update('qwe').digest('hex');
    db.run("INSERT OR IGNORE INTO users (username, password) VALUES (?, ?)", ["qwe", hashedPassword]);

    // Добавление страниц
    const pages = ['Pam', 'Ha', 'Engiroom', 'Certificate', 'Proxmox', 'Atlas'];
    pages.forEach(page => {
        db.run("INSERT OR IGNORE INTO pages (name) VALUES (?)", [page]);
    });

    // Автоматическое добавление записей в `page_access` для существующих пользователей
    db.all("SELECT id FROM users", [], (err, users) => {
        if (err) {
            console.error("Error fetching users:", err);
            return;
        }
        db.all("SELECT id FROM pages", [], (err, pages) => {
            if (err) {
                console.error("Error fetching pages:", err);
                return;
            }
            users.forEach(user => {
                pages.forEach(page => {
                    db.run(`
                        INSERT OR IGNORE INTO page_access (user_id, page_id) VALUES (?, ?)
                    `, [user.id, page.id], (err) => {
                        if (err) {
                            console.error("Error inserting page access:", err);
                        }
                    });
                });
            });
        });
    });
});

// Функция для сохранения логов в базу данных
const logToDatabase = (userId, page, action, status) => {
    db.run("INSERT INTO logs (user_id, page, action, status) VALUES (?, ?, ?, ?)", [userId, page, action, status], (err) => {
        if (err) {
            console.error("Error logging to database:", err);
        }
    });
};

// Функция для удаления старых логов
const deleteOldLogs = () => {
    const oneMonthAgo = new Date();
    oneMonthAgo.setMonth(oneMonthAgo.getMonth() - 1);
    const formattedDate = oneMonthAgo.toISOString().split('T')[0] + ' ' + oneMonthAgo.toTimeString().split(' ')[0];

    db.run("DELETE FROM logs WHERE timestamp < ?", [formattedDate], (err) => {
        if (err) {
            console.error("Error deleting old logs from database:", err);
        } else {
            console.log("Old logs deleted successfully");
        }
    });
};

// Настройка задачи по расписанию для удаления старых логов
cron.schedule('0 0 * * *', () => {
    deleteOldLogs();
}, {
    scheduled: true,
    timezone: "UTC"
});

// Passport middleware для авторизации
passport.use(new LocalStrategy(
    function(username, password, done) {
        db.get('SELECT * FROM users WHERE username = ?', username, (err, user) => {
            if (err) {
                logToDatabase('system', 'auth', `Database error during authentication: ${err.message}`, 'err');
                return done(err);
            }
            if (!user) {
                logToDatabase('system', 'auth', `Incorrect username: ${username}`, 'err');
                return done(null, false);
            }
            const hashedPassword = crypto.createHash('sha256').update(password).digest('hex');
            if (user.password !== hashedPassword) {
                logToDatabase('system', 'auth', `Incorrect password for username: ${username}`, 'err');
                return done(null, false);
            }
            return done(null, user);
        });
    }
));

passport.serializeUser((user, done) => {
    done(null, user.id);
});

passport.deserializeUser((id, done) => {
    db.get('SELECT * FROM users WHERE id = ?', id, (err, user) => {
        done(err, user);
    });
});

// Middleware
app.use(bodyParser.urlencoded({ extended: true }));
app.use(bodyParser.json());
app.use(session({
    store: new SQLiteStore({
        db: 'app.db',
        table: 'sessions', // Указываем имя таблицы
        concurrentDB: true
    }),
    secret: 'secret',
    resave: true,
    saveUninitialized: false
}));
app.use(passport.initialize());
app.use(passport.session());

// Middleware для логирования действий пользователей
app.use((req, res, next) => {
    if (req.isAuthenticated()) {
        const userId = req.user.id;
        const page = req.path;
        const action = `${req.method} ${req.originalUrl}`;
        logToDatabase(userId, page, action, 'ok');
    }
    next();
});

// Middleware для проверки прав доступа
function checkAccess(req, res, next) {
    if (req.isAuthenticated()) {
        const userId = req.user.id;
        const page = req.path.substring(1); // Убираем ведущий '/'
        
        // Проверяем доступ к `main.html`, который разрешен для всех авторизованных пользователей
        if (page === 'main') {
            return next();
        }

        // Проверяем доступ к другим страницам
        db.get(`
            SELECT pa.access 
            FROM page_access pa
            JOIN pages p ON pa.page_id = p.id
            WHERE pa.user_id = ? AND p.name = ?
        `, [userId, page], (err, row) => {
            if (err) {
                return next(err);
            }
            if (row && row.access === 1) {
                return next();
            }
            res.status(403).send('Forbidden');
        });
    } else {
        res.redirect('/');
    }
}

// Статические файлы
app.use('/images', express.static(path.join(__dirname, 'public', 'images')));
app.use('/css', express.static(path.join(__dirname, 'public', 'css')));

// Роуты
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.post('/login',
    passport.authenticate('local', { failureRedirect: '/' }),
    (req, res) => {
        // Обновляем сессию, чтобы связать её с пользователем
        db.run("UPDATE sessions SET user_id = ? WHERE session_id = ?", [req.user.id, req.sessionID], (err) => {
            if (err) {
                console.error("Error updating session with user ID:", err);
            }
        });
        res.redirect('/main');
    }
);

app.get('/main', isAuthenticated, checkAccess, (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'main.html'));
});

// Роуты для страниц
const pages = ['Pam', 'Ha', 'Engiroom', 'Certificate', 'Proxmox', 'Atlas'];
pages.forEach(page => {
    app.get(`/${page}`, isAuthenticated, checkAccess, (req, res) => {
        res.sendFile(path.join(__dirname, 'public', `${page}.html`));
    });
});

// Middleware для проверки авторизации
function isAuthenticated(req, res, next) {
    if (req.isAuthenticated()) {
        return next();
    }
    res.redirect('/');
}

// Роуты для сохранения и загрузки данных календаря
app.post('/save', isAuthenticated, (req, res) => {
    const data = JSON.stringify(req.body);
    const userId = req.user.id;
    db.run("INSERT INTO calendar_data (user_id, data) VALUES (?, ?)", [userId, data], (err) => {
        if (err) {
            logToDatabase(userId, 'save', `Error saving data: ${err.message}`, 'err');
            res.status(500).send('Error saving data');
        } else {
            res.send('Data saved successfully');
        }
    });
});

app.get('/load', isAuthenticated, (req, res) => {
    const userId = req.user.id;
    db.get("SELECT data FROM calendar_data WHERE user_id = ? ORDER BY id DESC LIMIT 1", [userId], (err, row) => {
        if (err) {
            logToDatabase(userId, 'load', `Error loading data: ${err.message}`, 'err');
            res.status(500).send('Error loading data');
        } else {
            res.json(row ? JSON.parse(row.data) : []);
        }
    });
});

// Маршрут для обработки POST-запросов на /query
app.post('/query', isAuthenticated, (req, res) => {
    try {
        const { query } = req.body;

        if (!query || typeof query !== 'string') {
            logToDatabase(req.user.id, '/query', 'Invalid query parameter', 'err');
            return res.status(400).send('Invalid query parameter');
        }

        console.log('Received query:', query);

        db.exec(query, (err) => {
            if (err) {
                logToDatabase(req.user.id, '/query', `Error executing query: ${err.message}`, 'err');
                console.error('Error executing query:', err);
                res.status(500).send('Error executing query');
            } else {
                logToDatabase(req.user.id, '/query', 'Query executed successfully', 'ok');
                res.send('Query executed successfully');
            }
        });
    } catch (error) {
        logToDatabase(req.user.id, '/query', `Exception in /query route: ${error.message}`, 'err');
        console.error('Exception in /query route:', error);
        res.status(500).send('An error occurred while processing the request');
    }
});

// Запуск сервера
app.listen(port, () => {
    console.log(`Server is running on port ${port}`);
});