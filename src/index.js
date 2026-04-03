'use strict';

require('dotenv').config();

const express = require('express');
const path = require('path');

const db = require('./database/db');
const calculator = require('./engine/calculator');
const whatsapp = require('./notifications/whatsapp');
const email = require('./notifications/email');
const claude = require('./agent/claude');
const { syncOrders, isDemoMode } = require('./woocommerce/client');
const { startScheduler, runReminders } = require('./scheduler/cron');

const app = express();
const PORT = process.env.PORT || 3004;

app.use(express.json());
app.use(express.static(path.join(__dirname, '../public')));

// ─── Status ──────────────────────────────────────────────────────────────────

app.get('/status', (req, res) => {
  res.json({
    status: 'ok',
    service: 'Droguería San Jorge — Sistema de Recordatorios',
    version: '1.0.0',
    demo: isDemoMode(),
    timestamp: new Date().toISOString()
  });
});

// ─── Admin Panel ─────────────────────────────────────────────────────────────

app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/admin.html'));
});

// ─── Stats ───────────────────────────────────────────────────────────────────

app.get('/api/stats', (req, res) => {
  try {
    const stats = db.getStats();
    res.json({ ...stats, demo: isDemoMode() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── Patients ────────────────────────────────────────────────────────────────

app.get('/api/patients', (req, res) => {
  try {
    const patients = db.getPatients();
    const result = patients.map(p => {
      const meds = db.getMedications(p.id);
      const activeMeds = meds.filter(m => m.active);
      const nextAlert = activeMeds.length > 0
        ? activeMeds.sort((a, b) => a.runs_out_date.localeCompare(b.runs_out_date))[0].runs_out_date
        : null;
      return { ...p, medications: meds, activeMedCount: activeMeds.length, nextAlertDate: nextAlert };
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/patients/:id', (req, res) => {
  try {
    const patient = db.getPatient(req.params.id);
    if (!patient) return res.status(404).json({ error: 'Paciente no encontrado' });
    const medications = db.getMedications(patient.id);
    const notifications = db.getNotifications(50).filter(n => n.patient_id === patient.id);
    res.json({ ...patient, medications, notifications });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/patients', (req, res) => {
  try {
    const { name, email: emailAddr, phone, notify_whatsapp, notify_email } = req.body;
    if (!name) return res.status(400).json({ error: 'El nombre es requerido' });
    const patient = db.createPatient({ name, email: emailAddr, phone, notify_whatsapp, notify_email });
    res.status(201).json(patient);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/patients/:id', (req, res) => {
  try {
    const patient = db.updatePatient(req.params.id, req.body);
    res.json(patient);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── Sync ────────────────────────────────────────────────────────────────────

app.post('/api/sync', async (req, res) => {
  try {
    console.log('🔄 Manual sync triggered...');
    const result = await syncOrders();
    console.log(`✅ Sync complete: ${JSON.stringify(result)}`);
    res.json({ success: true, ...result, demo: isDemoMode() });
  } catch (err) {
    console.error('[Sync] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ─── Send Reminders ──────────────────────────────────────────────────────────

app.post('/api/send-reminders', async (req, res) => {
  try {
    console.log('📨 Manual reminder send triggered...');
    const result = await runReminders({ db, calculator, whatsapp, email, claude });
    res.json({ success: true, ...result });
  } catch (err) {
    console.error('[Reminders] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ─── Notifications ───────────────────────────────────────────────────────────

app.get('/api/notifications', (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 100;
    const notifications = db.getNotifications(limit);
    res.json(notifications);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── Test Message ────────────────────────────────────────────────────────────

app.post('/api/patients/:id/test-message', async (req, res) => {
  try {
    const patient = db.getPatient(req.params.id);
    if (!patient) return res.status(404).json({ error: 'Paciente no encontrado' });

    const medications = db.getMedications(patient.id).filter(m => m.active);
    if (medications.length === 0) {
      return res.status(400).json({ error: 'El paciente no tiene medicamentos activos' });
    }

    const message = calculator.buildAlertMessage(patient, medications, 'whatsapp');
    const channel = req.body.channel || 'whatsapp';

    let result;
    if (channel === 'email' && patient.email) {
      result = await email.sendEmail(patient.email, patient.name, medications);
    } else if (patient.phone) {
      result = await whatsapp.sendWhatsApp(patient.phone, message);
    } else {
      return res.status(400).json({ error: 'El paciente no tiene teléfono ni email' });
    }

    res.json({ success: result.success, message, demo: result.demo });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── Upcoming Alerts ─────────────────────────────────────────────────────────

app.get('/api/alerts', (req, res) => {
  try {
    const days = parseInt(req.query.days) || 7;
    const meds = calculator.getMedicationsAlert(days);
    const groups = calculator.groupByPatient(meds);
    res.json(groups);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── Start ───────────────────────────────────────────────────────────────────

app.listen(PORT, () => {
  console.log(`\n💊 Droguería San Jorge — Sistema de Recordatorios`);
  console.log(`🌐 Server: http://localhost:${PORT}`);
  console.log(`📊 Admin:  http://localhost:${PORT}/admin`);
  console.log(`🎮 Mode:   ${isDemoMode() ? 'DEMO (no API keys)' : 'PRODUCCIÓN'}\n`);

  // Start the daily scheduler
  startScheduler({ db, calculator, whatsapp, email, claude });
});

module.exports = app;
