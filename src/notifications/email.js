'use strict';

require('dotenv').config();
const { daysUntilRunsOut } = require('../engine/calculator');

function buildEmailHtml(name, medications) {
  const firstName = name.split(' ')[0];
  const rows = medications.map(med => {
    const days = daysUntilRunsOut(med.runs_out_date);
    const urgency = days <= 2 ? '#c62828' : days <= 5 ? '#e65100' : '#1b5e20';
    const dayText = days <= 0 ? '¡Agotado!' : days === 1 ? '1 día' : `${days} días`;
    const rx = med.needs_prescription
      ? `<span style="color:#c62828;font-size:12px;">⚠️ Requiere fórmula médica</span>` : '';
    return `
      <tr>
        <td style="padding:12px 16px;border-bottom:1px solid #e8f5e9;">${med.product_name}</td>
        <td style="padding:12px 16px;border-bottom:1px solid #e8f5e9;text-align:center;">
          <strong style="color:${urgency}">${dayText}</strong>
          ${rx ? '<br>' + rx : ''}
        </td>
      </tr>`;
  }).join('');

  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f5f5f5;font-family:Arial,sans-serif;">
  <div style="max-width:600px;margin:32px auto;background:#fff;border-radius:8px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.1);">
    
    <!-- Header -->
    <div style="background:#1b5e20;padding:32px 24px;text-align:center;">
      <h1 style="color:#fff;margin:0;font-size:24px;">💊 Droguería San Jorge</h1>
      <p style="color:#a5d6a7;margin:8px 0 0;font-size:14px;">Sistema de Recordatorios de Medicamentos</p>
    </div>

    <!-- Body -->
    <div style="padding:32px 24px;">
      <h2 style="color:#1b5e20;margin:0 0 8px;">Hola, ${firstName}! 👋</h2>
      <p style="color:#555;margin:0 0 24px;">Te recordamos que los siguientes medicamentos se agotan pronto:</p>

      <table style="width:100%;border-collapse:collapse;margin-bottom:24px;">
        <thead>
          <tr style="background:#e8f5e9;">
            <th style="padding:12px 16px;text-align:left;color:#1b5e20;font-size:14px;">Medicamento</th>
            <th style="padding:12px 16px;text-align:center;color:#1b5e20;font-size:14px;">Días restantes</th>
          </tr>
        </thead>
        <tbody>
          ${rows}
        </tbody>
      </table>

      <!-- CTA -->
      <div style="text-align:center;margin:32px 0;">
        <a href="https://drogueriasanjorge.com" 
           style="background:#2e7d32;color:#fff;padding:14px 32px;border-radius:6px;text-decoration:none;font-size:16px;font-weight:bold;display:inline-block;">
          🛒 Pedir mis medicamentos
        </a>
      </div>

      <p style="color:#777;font-size:14px;text-align:center;margin:0;">
        También puedes escribirnos por WhatsApp o llamarnos directamente.
      </p>
    </div>

    <!-- Footer -->
    <div style="background:#f5f5f5;padding:20px 24px;text-align:center;border-top:1px solid #e0e0e0;">
      <p style="color:#888;font-size:12px;margin:0;">
        <strong>Droguería San Jorge</strong><br>
        <a href="https://drogueriasanjorge.com" style="color:#2e7d32;">drogueriasanjorge.com</a><br>
        Este es un recordatorio automático. Si no deseas recibirlos, contáctanos.
      </p>
    </div>
  </div>
</body>
</html>`;
}

async function sendEmail(to, name, medications) {
  const subject = `💊 Tus medicamentos se agotan pronto — Droguería San Jorge`;
  const html = buildEmailHtml(name, medications);

  if (!process.env.SENDGRID_API_KEY || process.env.SENDGRID_API_KEY === 'demo') {
    console.log(`[DEMO Email → ${to}]: ${subject}`);
    return { success: true, demo: true };
  }

  try {
    const sgMail = require('@sendgrid/mail');
    sgMail.setApiKey(process.env.SENDGRID_API_KEY);
    await sgMail.send({
      to,
      from: process.env.SENDGRID_FROM_EMAIL || 'recordatorios@drogueriasanjorge.com',
      subject,
      html
    });
    console.log(`[Email] Sent to ${to}`);
    return { success: true };
  } catch (err) {
    console.error(`[Email] Error sending to ${to}:`, err.message);
    return { success: false, error: err.message };
  }
}

module.exports = { sendEmail, buildEmailHtml };
