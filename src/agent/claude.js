'use strict';

require('dotenv').config();
const Anthropic = require('@anthropic-ai/sdk');

let client = null;

function getClient() {
  if (!client && process.env.ANTHROPIC_API_KEY) {
    client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  }
  return client;
}

// Analyze a product name and return medication info
async function analyzeMedication(productName) {
  const ai = getClient();
  if (!ai) {
    // Fallback without AI
    const { needsPrescription } = require('../engine/calculator');
    return {
      needsPrescription: needsPrescription(productName),
      category: 'medicamento',
      typicalDailyDose: 1,
      notes: 'Análisis sin IA (sin API key)'
    };
  }

  try {
    const response = await ai.messages.create({
      model: 'claude-3-haiku-20240307',
      max_tokens: 300,
      messages: [{
        role: 'user',
        content: `Analiza este producto de farmacia colombiana: "${productName}"
        
Responde SOLO con JSON válido con esta estructura:
{
  "needsPrescription": boolean,
  "category": "antibiótico|analgésico|cardiovascular|diabetes|vitamina|otro",
  "typicalDailyDose": número (unidades por día típicamente),
  "notes": "breve nota en español"
}`
      }]
    });

    const text = response.content[0].text.trim();
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      return JSON.parse(jsonMatch[0]);
    }
  } catch (err) {
    console.error('[Claude] Error analyzing medication:', err.message);
  }

  const { needsPrescription } = require('../engine/calculator');
  return {
    needsPrescription: needsPrescription(productName),
    category: 'medicamento',
    typicalDailyDose: 1,
    notes: 'Error en análisis IA'
  };
}

// Generate personalized reminder message
async function generateReminderMessage(patient, medications, channel = 'whatsapp') {
  const { buildAlertMessage, daysUntilRunsOut } = require('../engine/calculator');

  const ai = getClient();
  if (!ai) {
    return buildAlertMessage(patient, medications, channel);
  }

  try {
    const medList = medications.map(m => {
      const days = daysUntilRunsOut(m.runs_out_date);
      return `- ${m.product_name}: ${days} días restantes${m.needs_prescription ? ' (requiere fórmula)' : ''}`;
    }).join('\n');

    const channelNote = channel === 'whatsapp'
      ? 'Es para WhatsApp, usa emojis apropiados, máximo 300 palabras.'
      : 'Es para email, puede ser más formal y detallado.';

    const response = await ai.messages.create({
      model: 'claude-3-haiku-20240307',
      max_tokens: 400,
      messages: [{
        role: 'user',
        content: `Escribe un recordatorio personalizado y amigable en español para un paciente de la Droguería San Jorge en Colombia.

Paciente: ${patient.name}
Medicamentos que se agotan pronto:
${medList}

${channelNote}

El mensaje debe:
- Saludar por nombre
- Mencionar cada medicamento con días restantes
- Advertir sobre fórmula médica si aplica
- Invitar a hacer el pedido en drogueriasanjorge.com
- Ser cálido y profesional
- Firmar como "Droguería San Jorge"`
      }]
    });

    return response.content[0].text.trim();
  } catch (err) {
    console.error('[Claude] Error generating reminder:', err.message);
    return buildAlertMessage(patient, medications, channel);
  }
}

module.exports = { analyzeMedication, generateReminderMessage };
