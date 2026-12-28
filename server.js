const express = require('express');
const cors = require('cors');
const { Pool } = require('pg');
require('dotenv').config();

const app = express();
app.use(cors());
app.use(express.json());

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

app.get('/', (req, res) => {
  res.json({ status: 'OK', message: 'Multi-Distributor Pharma API is running!' });
});

// Distributor Register
app.post('/api/distributors/register', async (req, res) => {
  const { business_name, owner_name, mobile, address, drug_license_no, distributor_code, password } = req.body;
  try {
    const q = 'INSERT INTO distributors (business_name, owner_name, mobile, address, drug_license_no, distributor_code, password, status) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id, business_name, owner_name, mobile, address, drug_license_no, distributor_code, status';
    const result = await pool.query(q, [business_name, owner_name, mobile, address, drug_license_no, distributor_code.toUpperCase(), password, 'ACTIVE']);
    res.json({ success: true, distributor: result.rows[0] });
  } catch (err) {
    res.status(400).json({ success: false, error: 'हा मोबाईल किंवा डिस्ट्रिब्युटर कोड आधीच वापरला गेला आहे.' });
  }
});

// Distributor Login
app.post('/api/distributors/login', async (req, res) => {
  const { login_id, password } = req.body;
  try {
    const q = 'SELECT id, business_name, owner_name, mobile, address, drug_license_no, distributor_code, status FROM distributors WHERE (UPPER(distributor_code) = UPPER($1) OR mobile = $1) AND password = $2';
    const result = await pool.query(q, [login_id, password]);
    if (result.rows.length === 0) {
      return res.status(401).json({ success: false, error: 'चुकीचा कोड/मोबाईल किंवा पासवर्ड!' });
    }
    const dist = result.rows[0];
    if (dist.status !== 'ACTIVE') {
      return res.status(403).json({ success: false, error: 'तुमचे अकाउंट सध्या ' + dist.status + ' आहे.' });
    }
    res.json({ success: true, distributor: dist });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Get Distributor by Code
app.get('/api/distributors/by-code/:code', async (req, res) => {
  try {
    const q = 'SELECT id, business_name, address, mobile, distributor_code FROM distributors WHERE UPPER(distributor_code) = UPPER($1)';
    const result = await pool.query(q, [req.params.code]);
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'डिस्ट्रिब्युटर सापडला नाही.' });
    }
    res.json({ success: true, distributor: result.rows[0] });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Retailer Register
app.post('/api/retailers/register', async (req, res) => {
  const { store_name, owner_name, mobile, drug_license_no, distributor_id } = req.body;
  try {
    const q = 'INSERT INTO retailers (store_name, owner_name, mobile, drug_license_no, status, distributor_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *';
    const result = await pool.query(q, [store_name, owner_name, mobile, drug_license_no, 'PENDING', distributor_id || 1]);
    res.json({ success: true, retailer: result.rows[0] });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// Retailer Login
app.post('/api/retailers/login', async (req, res) => {
  const { login_id, password } = req.body;
  try {
    const q = 'SELECT * FROM retailers WHERE (retailer_code = $1 OR mobile = $1) AND password = $2';
    const result = await pool.query(q, [login_id, password]);
    if (result.rows.length === 0) {
      return res.status(401).json({ success: false, error: 'चुकीचा कोड/मोबाईल किंवा पासवर्ड!' });
    }
    const user = result.rows[0];
    if (user.status !== 'APPROVED') {
      return res.status(403).json({ success: false, error: 'तुमचे अकाउंट सध्या ' + user.status + ' आहे.' });
    }
    res.json({ success: true, retailer: user });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Get Products
app.get('/api/products', async (req, res) => {
  const distId = req.query.distributor_id;
  try {
    const result = distId
      ? await pool.query('SELECT * FROM products WHERE distributor_id = $1 ORDER BY id DESC', [distId])
      : await pool.query('SELECT * FROM products ORDER BY id DESC');
    res.json({ success: true, products: result.rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Add Product
app.post('/api/admin/products', async (req, res) => {
  const { name, company, category, packing, mrp, ptr, scheme, stock_status, distributor_id } = req.body;
  try {
    const q = 'INSERT INTO products (name, company, category, packing, mrp, ptr, scheme, stock_status, distributor_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *';
    const result = await pool.query(q, [name, company, category || 'BRANDED', packing, mrp, ptr, scheme, stock_status || 'IN_STOCK', distributor_id || 1]);
    res.json({ success: true, product: result.rows[0] });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Get Retailers (Admin)
app.get('/api/admin/retailers', async (req, res) => {
  const distId = req.query.distributor_id;
  try {
    const result = distId
      ? await pool.query('SELECT * FROM retailers WHERE distributor_id = $1 ORDER BY id DESC', [distId])
      : await pool.query('SELECT * FROM retailers ORDER BY id DESC');
    res.json({ success: true, retailers: result.rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Approve Retailer
app.put('/api/admin/retailers/:id/approve', async (req, res) => {
  const { retailer_code, password, status } = req.body;
  try {
    const q = 'UPDATE retailers SET retailer_code = $1, password = $2, status = $3 WHERE id = $4 RETURNING *';
    const result = await pool.query(q, [retailer_code, password, status || 'APPROVED', req.params.id]);
    res.json({ success: true, retailer: result.rows[0] });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Place Order (with items & payment)
app.post('/api/orders', async (req, res) => {
  const { retailer_id, total_amount, distributor_id, payment_method, payment_status, payment_ref, items } = req.body;
  const order_no = 'ORD-' + Date.now();
  try {
    const q = `
      INSERT INTO orders (order_no, retailer_id, total_amount, status, distributor_id, payment_method, payment_status, payment_ref)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING *
    `;
    const result = await pool.query(q, [
      order_no,
      retailer_id,
      total_amount,
      'PENDING',
      distributor_id || 1,
      payment_method || 'COD',
      payment_status || 'UNPAID',
      payment_ref || null
    ]);
    const order = result.rows[0];

    if (Array.isArray(items) && items.length > 0) {
      for (const item of items) {
        const qty = Number(item.qty) || 1;
        const rate = Number(item.ptr || item.rate) || 0;
        const freeQty = Number(item.free_qty) || 0;
        const gstPercent = Number(item.gst_percent) || 12;
        const discPercent = Number(item.discount_percent) || 0;
        const gross = qty * rate;
        const discAmount = item.discount_amount !== undefined
          ? Number(item.discount_amount)
          : Number((gross * (discPercent / 100)).toFixed(2));
        const taxable = Math.max(gross - discAmount, 0);
        const amount = Number((taxable + (taxable * gstPercent / 100)).toFixed(2));

        await pool.query(
          `INSERT INTO order_items (
            order_id, product_id, hsn_code, mfg, medicine_name, pkg,
            batch_no, expiry_date, mrp, qty, free_qty, rate,
            gst_percent, discount_percent, discount_amount, amount
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
          [
            order.id,
            item.id || null,
            item.hsn_code || '3004',
            item.company || item.mfg || '',
            item.name || item.medicine_name || 'Product',
            item.packing || item.pkg || '',
            item.batch_no || '',
            item.expiry_date || '',
            Number(item.mrp) || 0,
            qty,
            freeQty,
            rate,
            gstPercent,
            discPercent,
            discAmount,
            amount
          ]
        );

        // ऑर्डर झाल्यावर products मधून स्टॉक आपोआप कमी कर
        if (item.id) {
          await pool.query(
            `UPDATE products
             SET stock = GREATEST(COALESCE(stock, 0) - $1, 0),
                 stock_status = CASE WHEN GREATEST(COALESCE(stock, 0) - $1, 0) = 0 THEN 'Out of Stock' ELSE 'In Stock' END
             WHERE id = $2`,
            [qty + freeQty, item.id]
          );
        }
      }
    }

    res.json({ success: true, order });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Get Retailer Orders
app.get('/api/orders/retailer/:retailer_id', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM orders WHERE retailer_id = $1 ORDER BY id DESC', [req.params.retailer_id]);
    res.json({ success: true, orders: result.rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Get Admin Orders (with items)
app.get('/api/admin/orders', async (req, res) => {
  const distId = req.query.distributor_id;
  try {
    const baseSelect = `
      SELECT o.*, r.store_name, r.mobile, r.gstin AS retailer_gstin,
        COALESCE(
          (SELECT json_agg(json_build_object(
            'hsn_code', COALESCE(oi.hsn_code, p.hsn_code, '3004'),
            'mfg', COALESCE(NULLIF(oi.mfg, ''), p.company, ''),
            'name', COALESCE(NULLIF(oi.medicine_name, ''), p.name, 'Product'),
            'pkg', COALESCE(NULLIF(oi.pkg, ''), p.packing, ''),
            'batch_no', COALESCE(NULLIF(oi.batch_no, ''), p.batch_no, ''),
            'expiry_date', COALESCE(NULLIF(oi.expiry_date, ''), p.expiry_date, ''),
            'mrp', COALESCE(NULLIF(oi.mrp, 0), p.mrp, 0),
            'qty', oi.qty,
            'free_qty', COALESCE(oi.free_qty, 0),
            'ptr', oi.rate,
            'gst_percent', COALESCE(oi.gst_percent, p.gst_percent, 12),
            'discount_percent', COALESCE(oi.discount_percent, 0),
            'discount_amount', COALESCE(oi.discount_amount, 0),
            'amount', COALESCE(oi.amount, 0)
          ))
          FROM order_items oi
          LEFT JOIN products p ON oi.product_id = p.id
          WHERE oi.order_id = o.id),
          '[]'
        ) AS items
      FROM orders o
      LEFT JOIN retailers r ON o.retailer_id = r.id
    `;
    const result = distId
      ? await pool.query(baseSelect + ' WHERE o.distributor_id = $1 ORDER BY o.id DESC', [distId])
      : await pool.query(baseSelect + ' ORDER BY o.id DESC');
    res.json({ success: true, orders: result.rows });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Update Order Status
app.put('/api/admin/orders/:id/status', async (req, res) => {
  try {
    const result = await pool.query('UPDATE orders SET status = $1 WHERE id = $2 RETURNING *', [req.body.status, req.params.id]);
    res.json({ success: true, order: result.rows[0] });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});
// Update Order Payment Status
app.put('/api/admin/orders/:id/payment', async (req, res) => {
  try {
    const { payment_status } = req.body;
    const result = await pool.query(
      'UPDATE orders SET payment_status = $1 WHERE id = $2 RETURNING *',
      [payment_status || 'PAID', req.params.id]
    );
    res.json({ success: true, order: result.rows[0] });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});
const PORT = process.env.PORT || 3000;
if (require.main === module) {
  app.listen(PORT, () => console.log('Server running on port ' + PORT));
}

module.exports = app;
