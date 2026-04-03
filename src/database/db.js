'use strict';

require('dotenv').config();
const path = require('path');
const Database = require('better-sqlite3');

const DB_PATH = path.join(__dirname, '../../data/medication_reminder.db');

const db = new Database(DB_PATH);

// Enable WAL mode for better performance
db.pragma('journal_mode = WAL');

// Initialize tables
db.exec(`
  CREATE TABLE IF NOT EXISTS patients (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    woo_customer_id TEXT,
    name TEXT NOT NULL,
    email TEXT,
    phone TEXT,
    notify_whatsapp INTEGER DEFAULT 1,
    notify_email INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS medications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER NOT NULL,
    woo_order_id TEXT,
    product_name TEXT NOT NULL,
    quantity INTEGER NOT NULL,
    daily_dose INTEGER DEFAULT 1,
    purchase_date TEXT NOT NULL,
    runs_out_date TEXT,
    needs_prescription INTEGER DEFAULT 0,
    last_reminded_at TEXT,
    active INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER NOT NULL,
    medication_id INTEGER NOT NULL,
    type TEXT,
    message TEXT,
    status TEXT DEFAULT 'pending',
    sent_at TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );
`);

// ─── Patients ────────────────────────────────────────────────────────────────

function getPatients() {
  return db.prepare('SELECT * FROM patients ORDER BY name').all();
}

function getPatient(id) {
  return db.prepare('SELECT * FROM patients WHERE id = ?').get(id);
}

function getPatientByEmail(email) {
  return db.prepare('SELECT * FROM patients WHERE email = ?').get(email);
}

function createPatient({ woo_customer_id, name, email, phone, notify_whatsapp = 1, notify_email = 1 }) {
  const stmt = db.prepare(`
    INSERT INTO patients (woo_customer_id, name, email, phone, notify_whatsapp, notify_email)
    VALUES (@woo_customer_id, @name, @email, @phone, @notify_whatsapp, @notify_email)
  `);
  const result = stmt.run({ woo_customer_id, name, email, phone, notify_whatsapp, notify_email });
  return getPatient(result.lastInsertRowid);
}

function updatePatient(id, fields) {
  const allowed = ['name', 'email', 'phone', 'notify_whatsapp', 'notify_email', 'woo_customer_id'];
  const updates = Object.keys(fields)
    .filter(k => allowed.includes(k))
    .map(k => `${k} = @${k}`)
    .join(', ');
  if (!updates) return getPatient(id);
  db.prepare(`UPDATE patients SET ${updates} WHERE id = @id`).run({ ...fields, id });
  return getPatient(id);
}

// ─── Medications ─────────────────────────────────────────────────────────────

function getMedications(patientId) {
  if (patientId) {
    return db.prepare('SELECT * FROM medications WHERE patient_id = ? ORDER BY runs_out_date').all(patientId);
  }
  return db.prepare('SELECT * FROM medications ORDER BY runs_out_date').all();
}

function getMedication(id) {
  return db.prepare('SELECT * FROM medications WHERE id = ?').get(id);
}

function getMedicationByOrderAndProduct(woo_order_id, product_name) {
  return db.prepare('SELECT * FROM medications WHERE woo_order_id = ? AND product_name = ?').get(woo_order_id, product_name);
}

function createMedication({
  patient_id, woo_order_id, product_name, quantity, daily_dose = 1,
  purchase_date, runs_out_date, needs_prescription = 0
}) {
  const stmt = db.prepare(`
    INSERT INTO medications
      (patient_id, woo_order_id, product_name, quantity, daily_dose, purchase_date, runs_out_date, needs_prescription)
    VALUES
      (@patient_id, @woo_order_id, @product_name, @quantity, @daily_dose, @purchase_date, @runs_out_date, @needs_prescription)
  `);
  const result = stmt.run({ patient_id, woo_order_id, product_name, quantity, daily_dose, purchase_date, runs_out_date, needs_prescription });
  return getMedication(result.lastInsertRowid);
}

function updateMedication(id, fields) {
  const allowed = ['quantity', 'daily_dose', 'runs_out_date', 'needs_prescription', 'last_reminded_at', 'active'];
  const updates = Object.keys(fields)
    .filter(k => allowed.includes(k))
    .map(k => `${k} = @${k}`)
    .join(', ');
  if (!updates) return getMedication(id);
  db.prepare(`UPDATE medications SET ${updates} WHERE id = @id`).run({ ...fields, id });
  return getMedication(id);
}

function getActiveMedications() {
  return db.prepare('SELECT * FROM medications WHERE active = 1 ORDER BY runs_out_date').all();
}

function getMedicationsRunningOut(days = 7) {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() + days);
  const cutoffStr = cutoff.toISOString().split('T')[0];
  const today = new Date().toISOString().split('T')[0];
  return db.prepare(`
    SELECT m.*, p.name as patient_name, p.email as patient_email, p.phone as patient_phone,
           p.notify_whatsapp, p.notify_email
    FROM medications m
    JOIN patients p ON m.patient_id = p.id
    WHERE m.active = 1
      AND m.runs_out_date <= ?
      AND m.runs_out_date >= ?
    ORDER BY m.runs_out_date
  `).all(cutoffStr, today);
}

// ─── Notifications ───────────────────────────────────────────────────────────

function createNotification({ patient_id, medication_id, type, message, status = 'pending' }) {
  const stmt = db.prepare(`
    INSERT INTO notifications (patient_id, medication_id, type, message, status)
    VALUES (@patient_id, @medication_id, @type, @message, @status)
  `);
  const result = stmt.run({ patient_id, medication_id, type, message, status });
  return result.lastInsertRowid;
}

function getNotifications(limit = 100) {
  return db.prepare(`
    SELECT n.*, p.name as patient_name
    FROM notifications n
    JOIN patients p ON n.patient_id = p.id
    ORDER BY n.created_at DESC
    LIMIT ?
  `).all(limit);
}

function updateNotificationStatus(id, status, sent_at = null) {
  db.prepare(`
    UPDATE notifications SET status = @status, sent_at = @sent_at WHERE id = @id
  `).run({ id, status, sent_at: sent_at || (status === 'sent' ? new Date().toISOString() : null) });
}

// ─── Stats ───────────────────────────────────────────────────────────────────

function getStats() {
  const totalPatients = db.prepare('SELECT COUNT(*) as count FROM patients').get().count;
  const activeMedications = db.prepare('SELECT COUNT(*) as count FROM medications WHERE active = 1').get().count;
  const today = new Date().toISOString().split('T')[0];
  const sentToday = db.prepare(`
    SELECT COUNT(*) as count FROM notifications
    WHERE status = 'sent' AND sent_at >= ?
  `).get(today + ' 00:00:00').count;
  const pendingAlerts = db.prepare(`
    SELECT COUNT(*) as count FROM medications
    WHERE active = 1 AND runs_out_date <= date('now', '+7 days') AND runs_out_date >= date('now')
  `).get().count;
  return { totalPatients, activeMedications, sentToday, pendingAlerts };
}

module.exports = {
  db,
  getPatients,
  getPatient,
  getPatientByEmail,
  createPatient,
  updatePatient,
  getMedications,
  getMedication,
  getMedicationByOrderAndProduct,
  createMedication,
  updateMedication,
  getActiveMedications,
  getMedicationsRunningOut,
  createNotification,
  getNotifications,
  updateNotificationStatus,
  getStats
};
