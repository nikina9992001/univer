const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const bodyParser = require('body-parser');
const session = require('express-session');
const multer = require('multer');
const path = require('path');
const { Parser } = require('json2csv');

const app = express();
const port = 3000;

// Настройка базы данных
const db = new sqlite3.Database('database.sqlite'); // Создание базы данных на диске

// Создание таблицы для товаров, если она не существует
db.serialize(() => {
    db.run(`CREATE TABLE IF NOT EXISTS products (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT,
        serial_number TEXT,
        price REAL,
        description TEXT,
        status TEXT DEFAULT 'Зарезервировать',
        reserved_by_username TEXT,
        reserved_by_fullname TEXT,
        sold_to_username TEXT,
        sold_to_fullname TEXT,
        images TEXT
    )`);
});

// Настройка middleware
app.use(bodyParser.urlencoded({ extended: true }));
app.use(express.static('public')); // Папка для статических файлов
app.use(session({
    secret: 'secret',
    resave: false,
    saveUninitialized: true,
}));

// Настройка multer для загрузки файлов
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, 'public/uploads/'); // Папка для загрузки изображений
    },
    filename: (req, file, cb) => {
        cb(null, Date.now() + path.extname(file.originalname)); // Добавляем временную метку к имени файла
    }
});
const upload = multer({ storage: storage });

// Данные для входа администратора
const adminCredentials = { username: 'root', password: 'ROOTT,fy880re', role: 'admin' };

// Главная страница
app.get('/', (req, res) => {
    const userRole = req.session.user ? req.session.user.role : null;
    const filters = req.query; // Получаем фильтры из запроса

    // Формируем запрос в зависимости от роли и фильтров
    let query = 'SELECT * FROM products WHERE 1=1'; // Общий запрос
    const params = [];

    // Фильтры для администратора
    if (userRole === 'admin') {
        if (filters.status) {
            query += ' AND status = ?';
            params.push(filters.status);
        }
    } else {
        query += " AND status = 'Зарезервировать'";
    }

    // Фильтры для пользователя
    if (filters.name) {
        query += ' AND name = ?';
        params.push(filters.name);
    }

    if (filters.priceFrom || filters.priceTo) {
        if (filters.priceFrom) {
            query += ' AND price >= ?';
            params.push(filters.priceFrom);
        }
        if (filters.priceTo) {
            query += ' AND price <= ?';
            params.push(filters.priceTo);
        }
    }

    db.all(query, params, (err, products) => {
        if (err) {
            throw err;
        }
        res.send(`
<!DOCTYPE html>
<html lang="ru">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">

    <style>
/* Основные стили */
body {
    font-family: Arial;
    margin: 0;
    padding: 20px;
    background-color: #e6f2ff; /* Светлый фон для страницы */
}

h1, h4 {
    text-align: center;
    color: #003366; /* Темно-синий цвет заголовков */
}

.header {
    display: flex;
    justify-content: space-between; /* Расположение элементов по краям */
    align-items: center;
    padding: 10px 20px;
    background-color: #cce5ff; /* Светло-синий фон для заголовка */
    border-radius: 10px; /* Увеличил скругление для общего стиля */
    box-shadow: 0 4px 8px rgba(0, 0, 0, 0.1);
    margin-bottom: 20px;
}

.header .login-form,
.header .filter-form {
    display: flex; /* Горизонтальное расположение */
    align-items: center; /* Центрирование элементов по вертикали */
}

.header .login-form input,
.header .filter-form input,
.header .filter-form select {
    border-radius: 6px;
    padding: 8px;
    margin: 0 5px; /* Уменьшил отступы между элементами */
    border: 2px solid #007bff; /* Синий цвет рамки */
    font-size: 14px;
    background-color: #fff; /* Белый фон для элементов формы */
    box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1); /* Легкая тень для элементов формы */
    transition: box-shadow 0.3s ease;
}

.header .login-form input:focus,
.header .filter-form input:focus,
.header .filter-form select:focus {
    outline: none;
    box-shadow: 0 0 10px rgba(0, 123, 255, 0.5); /* Подсветка на фокусе */
}

.header .login-form button,
.header .filter-form button {
    background-color: #007BFF; /* Синий цвет кнопок */
    color: white;
    cursor: pointer;
    border: none;
    transition: background-color 0.3s ease;
    margin-left: 5px; /* Отступ слева от кнопок */
}

.header .login-form button:hover,
.header .filter-form button:hover {
    background-color: #0056b3; /* Темный синий цвет при наведении */
}

.product-container {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); /* Адаптация под мобильные */
    gap: 20px;
}

.product {
    border: 2px solid #007bff; /* Синяя рамка для продуктов */
    padding: 15px;
    background-color: #ffffff; /* Белый фон для продуктов */
    border-radius: 10px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    box-shadow: 0 4px 8px rgba(0, 0, 0, 0.1);
    transition: transform 0.3s ease, box-shadow 0.3s ease;
}

.product:hover {
    transform: translateY(-5px);
    box-shadow: 0 8px 16px rgba(0, 0, 0, 0.2);
}

.product img {
    width: 100%;
    height: auto;
    max-height: 200px;
    object-fit: cover;
    border-radius: 6px;
    margin-bottom: 15px;
}

.product-title {
    font-size: 18px;
    font-weight: bold;
    color: #003366; /* Темно-синий цвет для заголовков продуктов */
    margin-bottom: 10px;
}

.product-price {
    font-size: 16px;
    color: #007bff; /* Синий цвет для цен */
    margin-bottom: 15px;
}

.product-description {
    font-size: 14px;
    color: #555;
    margin-bottom: 20px;
}

.product-button {
    background-color: #007BFF; /* Синий цвет кнопки продукта */
    color: white;
    padding: 10px 20px;
    text-align: center;
    border: none;
    border-radius: 5px;
    cursor: pointer;
    transition: background-color 0.3s ease;
}

.product-button:hover {
    background-color: #0056b3; /* Темный синий цвет при наведении */
}

.carousel {
    width: 100%;
    margin: 0 auto;
}

.form {
    max-width: 400px;
    margin: 20px auto;
    padding: 15px;
    background-color: #cce5ff; /* Светло-синий фон для формы */
    border-radius: 10px;
    box-shadow: 0 4px 8px rgba(0, 0, 0, 0.1); /* Добавил тень для объема */
}

</style>

</head>
<body>
    ${req.session.user ? `<p>Добро пожаловать, ${req.session.user.username}!</p>` : ''}

    <div class="header">
        <div class="login-form">
            <h4>Вход под администратором</h4>
            <form action="/login" method="post">
                <input type="text" name="username" placeholder="Логин" required>
                <input type="password" name="password" placeholder="Пароль" required>
                <button type="submit">Войти</button>
            </form>
        </div>

        ${userRole === 'admin' ? `
            <div class="filter-form">
                <h4>Фильтры</h4>
                <form action="/" method="get">
                    <label for="status">Статус:</label>
                    <select name="status" id="status">
                        <option value="">Все</option>
                        <option value="Зарезервировать">Зарезервировать</option>
                        <option value="В резерве">В резерве</option>
                        <option value="Продано">Продано</option>
                    </select>
                    <button type="submit">Применить фильтр</button>
                </form>
            </div>
        ` : `
            <div class="filter-form">
                <h4>Фильтры</h4>
                <form action="/" method="get">
                    
                    <input type="text" name="name" id="name" placeholder="Введите название">
                    <label for="priceFrom">Цена от:</label>
                    <input type="number" name="priceFrom" id="priceFrom" placeholder="От">
                    <label for="priceTo">Цена до:</label>
                    <input type="number" name="priceTo" id="priceTo" placeholder="До">
                    <button type="submit">Применить фильтры</button>
                </form>
            </div>
        `}
    </div>

    ${userRole === 'admin' ? `
            
        <div class="form">
            <h2></h2>
            <div> <h4>Скачать все позиции<div class="csv-download">
                    <a href="/download-csv">
                        <button>Скачать CSV</button></h2>
                      </div>
            <a>Добавить новый товар</a>
            <form action="/add-product" method="post" enctype="multipart/form-data">
                <input type="file" name="images" multiple required>
                <input type="text" name="name" placeholder="Название" required>
                <input type="text" name="serial_number" placeholder="Серийный номер" required>
                <input type="number" name="price" placeholder="Цена" required>
                <textarea name="description" placeholder="Описание" required></textarea>
                <button type="submit">Добавить товар</button>
                    </a>
            </form>
  
        </div>
    ` : ''}

    <h4>Товары</h4>
    <div class="product-container">
        ${products.map(product => {
            const imagesArray = product.images ? product.images.split(',') : [];
            return `
                <div class="product">
                ${imagesArray.length > 0 ? `
                        <div class="carousel" data-flickity='{ "cellAlign": "left", "contain": true }'>
                            ${imagesArray.map(image => `
                                <div class="carousel-cell">
                                    <img src="${image}" onclick="openImage('${image}')">
                                </div>
                            `).join('')}
                        </div>
                    ` : ''}
                    <h3>${product.name}</h3>
                    <p>Серийный номер: ${product.serial_number}</p>
                    <p>Цена: ${product.price} руб.</p>
                    <p>Описание: ${product.description}</p>
                    <p>Статус: ${product.status}</p>

                     
                    
                    ${product.status === 'Зарезервировать' && !userRole ? `
                        <form action="/reserve/${product.id}" method="post" onsubmit="showReservationMessage(event)">
                            <input type="text" name="username" placeholder="Логин" required>
                            <input type="text" name="fullname" placeholder="ФИО" required>
                            <button type="submit">Можно зарезервировать</button>
                        </form>
                    ` : ''}

                   

                    
                    ${userRole === 'admin' && product.status === 'В резерве' ? `
                        <p>Зарезервировано пользователем: ${product.reserved_by_fullname} (${product.reserved_by_username})</p>
                        <form action="/status/${product.id}" method="post">
                            <select name="status" required>
                                <option value="Продано">Продано</option>
                                <option value="Зарезервировать">Отказ</option>
                            </select>
                            <button type="submit">Изменить статус</button>
                        </form>
                    ` : ''}
                    ${userRole === 'admin' && product.status === 'Продано' ? `
                        <p>Продано пользователю: ${product.reserved_by_fullname} (${product.reserved_by_username})</p>
                        <form action="/return-to-reserve/${product.id}" method="post" onsubmit="return confirm('Вы уверены, что хотите вернуть товар в резерв?');">
                            <button type="submit">Вернуть в резерв</button>
                        </form>
                    ` : ''}
                    ${userRole === 'admin' ? `
                        <form action="/delete/${product.id}" method="post" onsubmit="return confirm('Вы уверены, что хотите удалить этот товар?');">
                            <button type="submit">Удалить</button>
                        </form>
                    ` : ''}
                </div>
            `;
        }).join('')}
    </div>
    
    <script>
        function openImage(url) {
            window.open(url, '_blank');
        }
    </script>
    <script>
        function showReservationMessage(event) {
            event.preventDefault(); // Остановить стандартное поведение формы
            const form = event.target;
            const username = form.username.value; // Получение имени пользователя из формы

            // Здесь можно сделать AJAX-запрос для резервирования, если нужно

            alert('Резерв установлен для ' + username); // Сообщение
            form.submit(); // Отправить форму после отображения сообщения
        }
    </script>
    
</body>
</html>
        `);
    });
});

// Авторизация администратора
app.post('/login', (req, res) => {
    const { username, password } = req.body;
    if (username === adminCredentials.username && password === adminCredentials.password) {
        req.session.user = { username, role: adminCredentials.role };
        res.redirect('/');
    } else {
        res.send('Неверные данные. <a href="/">Попробовать снова</a>');
    }
});

// Добавление товара
app.post('/add-product', upload.array('images'), (req, res) => {
    const { name, serial_number, price, description } = req.body;
    const images = req.files.map(file => `/uploads/${file.filename}`).join(',');
    db.run('INSERT INTO products (name, serial_number, price, description, images) VALUES (?, ?, ?, ?, ?)',
        [name, serial_number, price, description, images], (err) => {
            if (err) {
                throw err;
            }
            res.redirect('/');
        });
});

// Резервирование товара
app.post('/reserve/:id', (req, res) => {
    const productId = req.params.id;
    const { username, fullname } = req.body;
    db.run('UPDATE products SET status = "В резерве", reserved_by_username = ?, reserved_by_fullname = ? WHERE id = ?',
        [username, fullname, productId], (err) => {
            if (err) {
                throw err;
            }
            res.redirect('/');
        });
});

// Изменение статуса товара
app.post('/status/:id', (req, res) => {
    const productId = req.params.id;
    const { status } = req.body;
    db.run('UPDATE products SET status = ? WHERE id = ?', [status, productId], (err) => {
        if (err) {
            throw err;
        }
        res.redirect('/');
    });
});

// Возврат товара в резерв
app.post('/return-to-reserve/:id', (req, res) => {
    const productId = req.params.id;
    db.run('UPDATE products SET status = "Зарезервировать", reserved_by_username = NULL, reserved_by_fullname = NULL WHERE id = ?', [productId], (err) => {
        if (err) {
            throw err;
        }
        res.redirect('/');
    });
});

// Удаление товара
app.post('/delete/:id', (req, res) => {
    const productId = req.params.id;
    db.run('DELETE FROM products WHERE id = ?', productId, (err) => {
        if (err) {
            throw err;
        }
        res.redirect('/');
    });
});
// Маршрут для скачивания CSV
app.get('/download-csv', (req, res) => {
    if (req.session.user && req.session.user.role === 'admin') {
        db.all('SELECT * FROM products', (err, products) => {
            if (err) {
                return res.status(500).send('Ошибка при получении данных из базы данных');
            }

            const csvFields = ['id', 'name', 'serial_number', 'price', 'description', 'status', 'reserved_by_username', 'reserved_by_fullname', 'sold_to_username', 'sold_to_fullname', 'images'];
            const json2csvParser = new Parser({ csvFields });
            const csv = json2csvParser.parse(products);

            res.header('Content-Type', 'text/csv');
            res.attachment('products.csv');
            res.send(csv);
        });
    } else {
        res.status(403).send('Нет доступа');
    }
});

// Запуск сервера
app.listen(port, () => {
    console.log(`Сервер запущен на http://localhost:${port}`);
});
