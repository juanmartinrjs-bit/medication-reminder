'use strict';

const { getMedicationsRunningOut } = require('../database/db');

// Extract quantity from product name e.g. "Metformina 850mg x30" → 30
function extractQuantityFromName(productName) {
  const match = productName.match(/x(\d+)/i);
  return match ? parseInt(match[1]) : 30; // default 30
}

// Calculate runs_out_date
function calculateRunsOutDate(purchaseDate, quantity, dailyDose = 1) {
  const daysSupply = Math.floor(quantity / dailyDose);
  const date = new Date(purchaseDate);
  date.setDate(date.getDate() + daysSupply);
  return date.toISOString().split('T')[0];
}

// Days remaining until medication runs out
function daysUntilRunsOut(runsOutDate) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const runOut = new Date(runsOutDate);
  runOut.setHours(0, 0, 0, 0);
  const diffMs = runOut - today;
  return Math.ceil(diffMs / (1000 * 60 * 60 * 24));
}

// Colombian prescription keywords
const PRESCRIPTION_KEYWORDS = [
  'amoxicilina', 'azitromicina', 'ciprofloxacino', 'metronidazol',
  'clonazepam', 'alprazolam', 'tramadol', 'morfina', 'ritalin',
  'metilfenidato', 'diazepam', 'lorazepam', 'codeina', 'codeína',
  'warfarina', 'acenocumarol', 'isotretinoina', 'isotretinoína'
];

function needsPrescription(productName) {
  const lower = productName.toLowerCase();
  return PRESCRIPTION_KEYWORDS.some(k => lower.includes(k));
}

// Get medications running out in next N days (from DB)
function getMedicationsAlert(daysAhead = 7) {
  return getMedicationsRunningOut(daysAhead);
}

// Build alert message for patient
function buildAlertMessage(patient, medications, channel = 'whatsapp') {
  const firstName = patient.name.split(' ')[0];
  const medicationLines = medications.map(med => {
    const days = daysUntilRunsOut(med.runs_out_date);
    const dayStr = days <= 0 ? '¡ya se agotó!' : days === 1 ? 'te queda 1 día' : `te quedan ${days} días`;
    const rxWarning = med.needs_prescription ? ' ⚠️ (requiere fórmula médica)' : '';
    return `• ${med.product_name}: ${dayStr}${rxWarning}`;
  }).join('\n');

  const hasPrescription = medications.some(m => m.needs_prescription);

  let message = `Hola ${firstName}! 👋 Te recordamos desde Droguería San Jorge que tus medicamentos se agotan pronto:\n\n${medicationLines}\n\n`;

  if (hasPrescription) {
    message += `⚠️ Algunos de tus medicamentos requieren fórmula médica. Recuerda tenerla lista.\n\n`;
  }

  message += `¿Quieres que te preparemos tu pedido? Escríbenos o visita drogueriasanjorge.com 💊`;

  return message;
}

// Group medications by patient_id
function groupByPatient(medications) {
  const groups = {};
  for (const med of medications) {
    const pid = med.patient_id;
    if (!groups[pid]) {
      groups[pid] = {
        patient: {
          id: pid,
          name: med.patient_name,
          email: med.patient_email,
          phone: med.patient_phone,
          notify_whatsapp: med.notify_whatsapp,
          notify_email: med.notify_email
        },
        medications: []
      };
    }
    groups[pid].medications.push(med);
  }
  return Object.values(groups);
}

module.exports = {
  extractQuantityFromName,
  calculateRunsOutDate,
  daysUntilRunsOut,
  needsPrescription,
  getMedicationsAlert,
  buildAlertMessage,
  groupByPatient
};
