const express = require('express');
const { Pool } = require('pg');
const path = require('path');
const cors = require('cors');

const app = express();
const port = 3001; // Порт сервера

// Подключение к PostgreSQL
const pool = new Pool({
  user: 'postgres',
  host: 'localhost',
  database: 'postgres',
  password: 'postgres',
  port: 5432,
});

// Проверка подключения к базе данных при запуске
const checkDatabaseConnection = async () => {
  try {
    const client = await pool.connect();
    console.log('Database connection successful');
    client.release();
  } catch (err) {
    console.error('Error connecting to the database:', err);
    process.exit(1); // Завершение процесса с ошибкой
  }
};

app.use(express.urlencoded({ extended: true }));
app.use(express.json()); // Для обработки JSON запросов
app.use(express.static('public'));
app.use(cors()); // Разрешение CORS

// Главная страница с формой для отправки SQL-запросов
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'Ha.html'));
});

// Обработка SQL-запросов
app.post('/query', async (req, res) => {
  const query = req.body.query;

  if (!query) {
    return res.status(400).send('Query is required');
  }

  try {
    const result = await pool.query(query);
    console.log('Query executed successfully');
    res.json(result.rows);
  } catch (err) {
    console.error('Error executing query:', err);
    res.status(500).send('Error executing query');
  }
});

// Запуск сервера
app.listen(port, async () => {
  console.log(`Oracle server running on port ${port}.`);
  await checkDatabaseConnection();
});
