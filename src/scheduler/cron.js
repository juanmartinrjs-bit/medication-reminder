'use strict';

const schedule = require('node-schedule');

function startScheduler({ db, calculator, whatsapp, email, claude }) {
  // Run every day at 9:00 AM Colombia time (UTC-5 = 14:00 UTC)
  const job = schedule.scheduleJob('0 14 * * *', async () => {
    await runReminders({ db, calculator, whatsapp, email, claude });
  });

  console.log('⏰ Scheduler started — daily reminders at 9:00 AM Colombia time');
  return job;
}

async function runReminders({ db, calculator, whatsapp, email, claude }) {
  console.log('🔔 Running daily medication reminder check...');

  const medicationsRunningOut = calculator.getMedicationsAlert(7);
  const groups = calculator.groupByPatient(medicationsRunningOut);

  let sent = 0;
  let failed = 0;

  for (const { patient, medications } of groups) {
    try {
      let message;
      try {
        message = await claude.generateReminderMessage(patient, medications, 'whatsapp');
      } catch {
        message = calculator.buildAlertMessage(patient, medications, 'whatsapp');
      }

      // Send WhatsApp if enabled and phone available
      if (patient.notify_whatsapp && patient.phone) {
        const result = await whatsapp.sendWhatsApp(patient.phone, message);
        for (const med of medications) {
          const notifId = db.createNotification({
            patient_id: patient.id,
            medication_id: med.id,
            type: 'whatsapp',
            message,
            status: result.success ? 'sent' : 'failed'
          });
          if (result.success) {
            db.updateNotificationStatus(notifId, 'sent');
            db.updateMedication(med.id, { last_reminded_at: new Date().toISOString() });
          }
        }
        if (result.success) sent++; else failed++;
      }

      // Send Email if enabled and email available
      if (patient.notify_email && patient.email) {
        const result = await email.sendEmail(patient.email, patient.name, medications);
        for (const med of medications) {
          const notifId = db.createNotification({
            patient_id: patient.id,
            medication_id: med.id,
            type: 'email',
            message: `Email: ${patient.email}`,
            status: result.success ? 'sent' : 'failed'
          });
          if (result.success) {
            db.updateNotificationStatus(notifId, 'sent');
          }
        }
        if (result.success) sent++; else failed++;
      }
    } catch (err) {
      console.error(`[Scheduler] Error sending reminders for patient ${patient.id}:`, err.message);
      failed++;
    }
  }

  console.log(`✅ Reminders done — sent: ${sent}, failed: ${failed}, patients: ${groups.length}`);
  return { sent, failed, patients: groups.length };
}

module.exports = { startScheduler, runReminders };
