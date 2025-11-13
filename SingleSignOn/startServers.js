const { exec } = require('child_process');

// Функция для запуска сервера
const startServer = (serverScript) => {
    return new Promise((resolve, reject) => {
        const serverProcess = exec(`node ${serverScript}`, (err, stdout, stderr) => {
            if (err) {
                console.error(`Error starting ${serverScript}: ${err.message}`);
                reject(err);
                return;
            }
            console.log(`${serverScript} output: ${stdout}`);
            if (stderr) {
                console.error(`${serverScript} stderr: ${stderr}`);
            }
            resolve();
        });

        serverProcess.on('exit', (code) => {
            console.log(`${serverScript} exited with code ${code}`);
        });
    });
};

// Запуск серверов
const startServers = async () => {
    try {
        console.log('Starting servers...');
        await Promise.all([
            startServer('oracleServer.js'),
            startServer('PotgreServer.js'),
            startServer('mainServer.js')
        ]);
        console.log('All servers started successfully');
    } catch (err) {
        console.error('Error starting servers:', err.message);
    }
};

startServers();
