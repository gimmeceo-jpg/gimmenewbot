const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const DB_DIR = path.join(__dirname, '../database');
const DB_PATH = path.join(DB_DIR, 'gimme.db');

// Ensure database directory exists
if (!fs.existsSync(DB_DIR)) {
  fs.mkdirSync(DB_DIR, { recursive: true });
}

let db;

function getDB() {
  if (!db) {
    db = new Database(DB_PATH);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
  }
  return db;
}

function initDB() {
  const database = getDB();

  database.exec(`
    CREATE TABLE IF NOT EXISTS products (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
      superliquor_price   REAL DEFAULT NULL,
      liquorland_price    REAL DEFAULT NULL,
      thirstyliquor_price REAL DEFAULT NULL,
      bottleo_price       REAL DEFAULT NULL,
      gimme_price         REAL DEFAULT NULL,
      created_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at  DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS price_history (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id  INTEGER NOT NULL,
      superliquor_price   REAL DEFAULT NULL,
      liquorland_price    REAL DEFAULT NULL,
      thirstyliquor_price REAL DEFAULT NULL,
      bottleo_price       REAL DEFAULT NULL,
      gimme_price         REAL DEFAULT NULL,
      snapshot_week TEXT NOT NULL,
      created_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_history_product
      ON price_history(product_id, snapshot_week);

    CREATE TRIGGER IF NOT EXISTS update_products_timestamp
      AFTER UPDATE ON products
      BEGIN
        UPDATE products SET updated_at = CURRENT_TIMESTAMP WHERE id = NEW.id;
      END;
  `);

  console.log('✅ Database initialised at', DB_PATH);
  return database;
}

module.exports = { getDB, initDB };
