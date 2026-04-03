'use strict';

require('dotenv').config();
const fetch = require('node-fetch');
const {
  getPatientByEmail, createPatient,
  getMedicationByOrderAndProduct, createMedication
} = require('../database/db');
const { calculateRunsOutDate, extractQuantityFromName, needsPrescription } = require('../engine/calculator');
const { analyzeMedication } = require('../agent/claude');

const WOO_URL = process.env.WOO_URL || 'https://www.drogueriasanjorge.com';
const WOO_KEY = process.env.WOO_CONSUMER_KEY || 'demo';
const WOO_SECRET = process.env.WOO_CONSUMER_SECRET || 'demo';

const isDemoMode = () => !WOO_KEY || WOO_KEY === 'demo';

// Fetch recent orders from WooCommerce
async function getOrders(page = 1, perPage = 100) {
  if (isDemoMode()) return getDemoOrders();

  const url = `${WOO_URL}/wp-json/wc/v3/orders?consumer_key=${WOO_KEY}&consumer_secret=${WOO_SECRET}&per_page=${perPage}&page=${page}&status=completed`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`WooCommerce error: ${response.status} ${response.statusText}`);
  return response.json();
}

// Fetch single customer
async function getCustomer(customerId) {
  if (isDemoMode()) return null;

  const url = `${WOO_URL}/wp-json/wc/v3/customers/${customerId}?consumer_key=${WOO_KEY}&consumer_secret=${WOO_SECRET}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`WooCommerce error: ${response.status}`);
  return response.json();
}

// Sync orders → creates/updates patients and medications in DB
async function syncOrders() {
  const orders = await getOrders();
  let synced = 0;
  let newPatients = 0;
  let newMedications = 0;

  for (const order of orders) {
    try {
      // Extract customer info
      const customer = order.customer || order.billing || {};
      const email = customer.email || `patient_${order.id}@demo.local`;
      const name = `${customer.first_name || ''} ${customer.last_name || ''}`.trim() || `Paciente #${order.id}`;
      const phone = customer.phone || null;
      const woo_customer_id = String(customer.id || order.id);

      // Find or create patient
      let patient = getPatientByEmail(email);
      if (!patient) {
        patient = createPatient({ woo_customer_id, name, email, phone });
        newPatients++;
      }

      const purchaseDate = (order.date_created || new Date().toISOString()).split('T')[0];
      const lineItems = order.line_items || [];

      for (const item of lineItems) {
        const productName = item.name;
        const woo_order_id = String(order.id);

        // Skip if already imported
        const existing = getMedicationByOrderAndProduct(woo_order_id, productName);
        if (existing) continue;

        // Extract quantity from product name (e.g. x30)
        const extractedQty = extractQuantityFromName(productName);
        const quantity = extractedQty * (item.quantity || 1);

        // Use Claude to analyze medication (with fallback)
        let analysis;
        try {
          analysis = await analyzeMedication(productName);
        } catch {
          analysis = { needsPrescription: needsPrescription(productName), typicalDailyDose: 1 };
        }

        const dailyDose = analysis.typicalDailyDose || 1;
        const runs_out_date = calculateRunsOutDate(purchaseDate, quantity, dailyDose);

        createMedication({
          patient_id: patient.id,
          woo_order_id,
          product_name: productName,
          quantity,
          daily_dose: dailyDose,
          purchase_date: purchaseDate,
          runs_out_date,
          needs_prescription: analysis.needsPrescription ? 1 : 0
        });
        newMedications++;
      }
      synced++;
    } catch (err) {
      console.error(`[WooCommerce] Error processing order ${order.id}:`, err.message);
    }
  }

  return { synced, newPatients, newMedications };
}

function getDemoOrders() {
  return [
    {
      id: 1001,
      customer: { id: 'c1', first_name: 'María', last_name: 'González', email: 'maria@demo.com', phone: '+573001234567' },
      date_created: '2026-03-01',
      line_items: [
        { name: 'Metformina 850mg x30', quantity: 2, product_id: 101 },
        { name: 'Enalapril 10mg x30', quantity: 1, product_id: 102 }
      ]
    },
    {
      id: 1002,
      customer: { id: 'c2', first_name: 'Carlos', last_name: 'Ramírez', email: 'carlos@demo.com', phone: '+573009876543' },
      date_created: '2026-03-10',
      line_items: [
        { name: 'Acetaminofén 500mg x10', quantity: 3, product_id: 103 },
        { name: 'Amoxicilina 500mg x21', quantity: 1, product_id: 104 }
      ]
    },
    {
      id: 1003,
      customer: { id: 'c3', first_name: 'Ana', last_name: 'Martínez', email: 'ana@demo.com', phone: '+573151234567' },
      date_created: '2026-03-15',
      line_items: [
        { name: 'Atorvastatina 20mg x30', quantity: 1, product_id: 105 },
        { name: 'Losartán 50mg x30', quantity: 2, product_id: 106 }
      ]
    },
    {
      id: 1004,
      customer: { id: 'c4', first_name: 'Jorge', last_name: 'Pérez', email: 'jorge@demo.com', phone: '+573201234567' },
      date_created: '2026-03-20',
      line_items: [
        { name: 'Omeprazol 20mg x14', quantity: 2, product_id: 107 }
      ]
    },
    {
      id: 1005,
      customer: { id: 'c5', first_name: 'Lucía', last_name: 'Torres', email: 'lucia@demo.com', phone: '+573301234567' },
      date_created: '2026-03-25',
      line_items: [
        { name: 'Vitamina C 500mg x30', quantity: 1, product_id: 108 },
        { name: 'Calcio + Vitamina D x30', quantity: 1, product_id: 109 }
      ]
    }
  ];
}

module.exports = { getOrders, getCustomer, syncOrders, getDemoOrders, isDemoMode };
