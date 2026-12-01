// Install first (from the server folder): npm install mysql2 dotenv
require("dotenv").config();            // reads DB_USER, DB_PASSWORD, ... from server/.env
const mysql = require("mysql2/promise");

// A pool keeps a few connections open and reuses them, which is faster
// than opening a new connection for every request.
const pool = mysql.createPool({
    host: process.env.DB_HOST || "127.0.0.1",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    waitForConnections: true,
    connectionLimit: 10
});

module.exports = { pool };

// Run "node mysql.js" on its own to test the connection.
if (require.main === module) {
    pool.query("SELECT NOW() AS now, DATABASE() AS db")
        .then(([rows]) => {
            console.log("Connected to MySQL:", rows[0]);
            return pool.end();
        })
        .catch((err) => {
            console.error("Connection failed:", err.message);
            process.exit(1);
        });
}