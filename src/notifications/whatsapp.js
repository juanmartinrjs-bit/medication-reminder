'use strict';

require('dotenv').config();

async function sendWhatsApp(to, message) {
  if (!process.env.TWILIO_ACCOUNT_SID || process.env.TWILIO_ACCOUNT_SID === 'demo') {
    console.log(`[DEMO WhatsApp → ${to}]:\n${message}\n`);
    return { success: true, demo: true };
  }

  try {
    const twilio = require('twilio');
    const client = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
    const msg = await client.messages.create({
      from: `whatsapp:${process.env.TWILIO_WHATSAPP_FROM}`,
      to: `whatsapp:${to}`,
      body: message
    });
    console.log(`[WhatsApp] Sent to ${to}, SID: ${msg.sid}`);
    return { success: true, sid: msg.sid };
  } catch (err) {
    console.error(`[WhatsApp] Error sending to ${to}:`, err.message);
    return { success: false, error: err.message };
  }
}

module.exports = { sendWhatsApp };
