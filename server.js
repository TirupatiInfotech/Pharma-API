require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { Pool } = require('pg');

const app = express();
app.use(cors());
app.use(express.json());

// Neon PostgreSQL Connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

// 1. हेल्थ चेक (सर्व्हर चालू आहे का ते पाहण्यासाठी)
app.get('/', (req, res) => {
  res.json({ status: 'OK', message: 'Pharma Distributor API is running!' });
});

// ==========================================
// RETAILER ROUTES (index.html साठी)
// ==========================================

// नवीन रिटेलर रजिस्ट्रेशन
app.post('/api/retailers/register', async (req, res) => {
  const { store_name, owner_name, mobile, drug_license_no } = req.body;
  try {
    const result = await pool.query(
      `INSERT INTO retailers (store_name, owner_name, mobile, drug_license_no, status)
       VALUES ($1, $2, $3, $4, 'PENDING') RETURNING id, store_name, mobile, status`,
      [store_name, owner_name, mobile, drug_license_no]
    );
    res.status(201).json({ success: true, retailer: result.rows[0] });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// रिटेलर लॉगिन (Retailer Code किंवा Mobile + Password)
app.post('/api/retailers/login', async (req, res) => {
  const { login_id, password } = req.body;
  try {
    const result = await pool.query(
      `SELECT id, retailer_code, store_name, owner_name, mobile, drug_license_no, status, pending_balance
       FROM retailers
       WHERE (retailer_code = $1 OR mobile = $1) AND password_hash = $2`,
      [login_id, password]
    );
    if (result.rows.length === 0) {
      return res.status(401).json({ success: false, error: 'चुकीचा ID किंवा पासवर्ड' });
    }
    const user = result.rows[0];
    if (user.status !== 'APPROVED') {
      return res.status(403).json({ success: false, error: तुमचे अकाउंट सध्या ${user.status} आहे. });
    }
    res.json({ success: true, retailer: user });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// सर्व औषधे (Products) मिळवणे
app.get('/api/products', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM products ORDER BY id DESC');
    res.json({ success: true, products: result.rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// नवीन ऑर्डर तयार करणे
app.post('/api/orders', async (req, res) => {
  const { retailer_id, items, total_amount } = req.body;
  const order_no = 'ORD-' + Date.now();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const orderRes = await client.query(
      `INSERT INTO orders (order_no, retailer_id, total_amount, status)
       VALUES ($1, $2, $3, 'PENDING') RETURNING *`,
      [order_no, retailer_id, total_amount]
    );
    const orderId = orderRes.rows[0].id;

    for (const item of items) {
      await client.query(
        `INSERT INTO order_items (order_id, product_id, qty, rate)
         VALUES ($1, $2, $3, $4)`,
        [orderId, item.product_id, item.qty, item.rate]
      );
    }

    await client.query('COMMIT');
    res.status(201).json({ success: true, order: orderRes.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(500).json({ success: false, error: err.message });
  } finally {
    client.release();
  }
});

// एका रिटेलरच्या सर्व ऑर्डर्स पाहणे
app.get('/api/orders/retailer/:retailerId', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM orders WHERE retailer_id = $1 ORDER BY created_at DESC',
      [req.params.retailerId]
    );
    res.json({ success: true, orders: result.rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==========================================
// ADMIN ROUTES (admin.html साठी)
// ==========================================

// सर्व रिटेलर्स यादी
app.get('/api/admin/retailers', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM retailers ORDER BY created_at DESC');
    res.json({ success: true, retailers: result.rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// रिटेलर अप्रूव्ह करणे आणि ID / पासवर्ड सेट करणे
app.put('/api/admin/retailers/:id/approve', async (req, res) => {
  const { retailer_code, password, status } = req.body;
  try {
    const result = await pool.query(
      `UPDATE retailers
       SET retailer_code = $1, password_hash = $2, status = $3
       WHERE id = $4 RETURNING *`,
      [retailer_code, password, status || 'APPROVED', req.params.id]
    );
    res.json({ success: true, retailer: result.rows[0] });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// नवीन प्रॉडक्ट ॲड करणे
app.post('/api/admin/products', async (req, res) => {
  const { name, company, category, packing, mrp, ptr, scheme, stock_status } = req.body;
  try {
    const result = await pool.query(
      `INSERT INTO products (name, company, category, packing, mrp, ptr, scheme, stock_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [name, company, category || 'BRANDED', packing, mrp, ptr, scheme || '', stock_status || 'IN_STOCK']
    );
    res.status(201).json({ success: true, product: result.rows[0] });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// सर्व ऑर्डर्स पाहणे (Admin साठी)
app.get('/api/admin/orders', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT o.*, r.store_name, r.mobile
      FROM orders o
      JOIN retailers r ON o.retailer_id = r.id
      ORDER BY o.created_at DESC
    `);
    res.json({ success: true, orders: result.rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ऑर्डर स्टेटस बदलणे (PENDING -> PACKED -> OUT_FOR_DELIVERY -> DELIVERED)
app.put('/api/admin/orders/:id/status', async (req, res) => {
  const { status } = req.body;
  try {
    const result = await pool.query(
      'UPDATE orders SET status = $1 WHERE id = $2 RETURNING *',
      [status, req.params.id]
    );
    res.json({ success: true, order: result.rows[0] });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(Server running on port ${PORT}));
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(Server running on port ${PORT}));
