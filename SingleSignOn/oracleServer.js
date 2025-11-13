const express = require('express');
const oracledb = require('oracledb');
const cors = require('cors');
const bodyParser = require('body-parser');

const app = express();
const port = 3002;

const dbConfig = {
  user: 'system',
  password: 'qwe',
  connectString: 'localhost/ORCL'
};

app.use(cors());
app.use(bodyParser.json());

app.post('/query', async (req, res) => {
  const { query } = req.body;
  let connection;

  // Валидация запроса
  if (!query || typeof query !== 'string') {
    return res.status(400).json({ error: 'Invalid query parameter' });
  }

  try {
    connection = await oracledb.getConnection(dbConfig);

    // Выполнение запроса
    const result = await connection.execute(query, [], { outFormat: oracledb.OUT_FORMAT_OBJECT });

    // Отправка результата
    res.json(result.rows);
  } catch (err) {
    console.error('Error executing query:', err);
    res.status(500).json({ error: 'Error executing query', details: err.message });
  } finally {
    if (connection) {
      try {
        await connection.close();
      } catch (err) {
        console.error('Error closing connection:', err);
      }
    }
  }
});

app.listen(port, () => {
  console.log(`Oracle SQL server running on port ${port}`);
});

module.exports = app;
