const express = require("express");
const { requireAuth, requireRole } = require("../middleware/auth");
const router = express.Router();

function uuid(value) {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
function validateProduct(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const name = typeof data.name === "string" ? data.name.trim().slice(0, 120) : "";
  const description = typeof data.description === "string" ? data.description.trim().slice(0, 2000) : "";
  const rawPrice = data.price;
  if ((typeof rawPrice !== "number" && typeof rawPrice !== "string") || String(rawPrice).trim() === "") return null;
  const price = Number(rawPrice);
  const stock = data.stock_quantity === "" || data.stock_quantity === null || data.stock_quantity === undefined
    ? null : Number(data.stock_quantity);
  const category = typeof data.category === "string" ? data.category.trim().slice(0, 100) : "";
  const imageUrls = Array.isArray(data.image_urls) ? data.image_urls : (typeof data.image_url === "string" && data.image_url.trim() ? [data.image_url.trim()] : []);
  if (name.length < 2 || category.length < 2 || !Number.isFinite(price) || price < 0) return null;
  if (stock !== null && (!Number.isInteger(stock) || stock < 0)) return null;
  if (imageUrls.length > 8 || imageUrls.some(u => typeof u !== "string" || u.length > 1000 || !u.startsWith("https://"))) return null;
  return { name, description, price, stock, category, imageUrls };
}
async function sellerStore(pool, userId) {
  const r = await pool.query("SELECT id FROM stores WHERE owner_user_id=$1 LIMIT 1", [userId]);
  return r.rows[0] || null;
}

router.use((req, res, next) => requireAuth(req.app.locals.pool)(req, res, next));
router.use(requireRole("seller"));

router.get("/products", async (req, res) => {
  try {
    const store = await sellerStore(req.app.locals.pool, req.user.id);
    if (!store) return res.status(404).json({ success:false, message:"لم يتم العثور على متجرك" });
    const r = await req.app.locals.pool.query(
      "SELECT p.id,p.name,p.description,p.price,p.stock_quantity,p.product_status,c.name AS category,(SELECT pi.image_url FROM product_images pi WHERE pi.product_id=p.id ORDER BY pi.display_order LIMIT 1) AS image_url, ARRAY(SELECT pi.image_url FROM product_images pi WHERE pi.product_id=p.id ORDER BY pi.display_order) AS image_urls FROM products p LEFT JOIN categories c ON c.id=p.category_id WHERE p.store_id=$1 ORDER BY p.created_at DESC",
      [store.id]
    );
    return res.json({ success:true, products:r.rows });
  } catch (e) {
    console.error("Seller products error:", e.message);
    return res.status(500).json({ success:false, message:"تعذر تحميل المنتجات" });
  }
});

router.post("/products", async (req, res) => {
  const product = validateProduct(req.body);
  if (!product) return res.status(400).json({ success:false, message:"تحقق من اسم المنتج والسعر والكمية ورابط الصورة" });
  let client;
  try {
    client = await req.app.locals.pool.connect();
    await client.query("BEGIN");
    const store = await sellerStore(client, req.user.id);
    if (!store) {
      await client.query("ROLLBACK");
      return res.status(404).json({ success:false, message:"لم يتم العثور على متجرك" });
    }
    const cat = product.category ? await client.query("SELECT id FROM categories WHERE is_active=TRUE AND (name=$1 OR slug=$1) LIMIT 1", [product.category]) : { rows:[] };
    if (!cat.rows.length) {
      await client.query("ROLLBACK");
      return res.status(400).json({ success:false, message:"التصنيف المختار غير متوفر" });
    }
    const r = await client.query(
      "INSERT INTO products (store_id,category_id,name,description,price,stock_quantity,product_status) VALUES ($1,$2,$3,$4,$5,$6,'active') RETURNING id,name,description,price,stock_quantity,product_status",
      [store.id,cat.rows[0].id,product.name,product.description,product.price,product.stock]
    );
    for (let i=0;i<product.imageUrls.length;i++) await client.query("INSERT INTO product_images (product_id,image_url,display_order) VALUES ($1,$2,$3)", [r.rows[0].id,product.imageUrls[i],i]);
    await client.query("COMMIT");
    return res.status(201).json({ success:true, message:"تمت إضافة المنتج", product:r.rows[0] });
  } catch (e) {
    if (client) { try { await client.query("ROLLBACK"); } catch {} }
    console.error("Add product error:", e.message);
    return res.status(500).json({ success:false, message:"تعذرت إضافة المنتج" });
  } finally { if (client) client.release(); }
});

router.put("/products/:id", async (req, res) => {
  const product = validateProduct(req.body);
  if (!uuid(req.params.id) || !product) return res.status(400).json({ success:false, message:"بيانات المنتج غير صحيحة" });
  let client;
  try {
    client = await req.app.locals.pool.connect();
    await client.query("BEGIN");
    const store = await sellerStore(client, req.user.id);
    if (!store) {
      await client.query("ROLLBACK");
      return res.status(404).json({ success:false, message:"لم يتم العثور على متجرك" });
    }
    const cat = product.category ? await client.query("SELECT id FROM categories WHERE is_active=TRUE AND (name=$1 OR slug=$1) LIMIT 1", [product.category]) : { rows:[] };
    if (!cat.rows.length) {
      await client.query("ROLLBACK");
      return res.status(400).json({ success:false, message:"التصنيف المختار غير متوفر" });
    }
    const r = await client.query(
      "UPDATE products SET category_id=$1,name=$2,description=$3,price=$4,stock_quantity=$5,updated_at=NOW() WHERE id=$6 AND store_id=$7 RETURNING id,name,description,price,stock_quantity,product_status",
      [cat.rows[0]?.id || null,product.name,product.description,product.price,product.stock,req.params.id,store.id]
    );
    if (!r.rows.length) {
      await client.query("ROLLBACK");
      return res.status(404).json({ success:false, message:"المنتج غير موجود في متجرك" });
    }
    await client.query("DELETE FROM product_images WHERE product_id=$1", [req.params.id]);
    for (let i=0;i<product.imageUrls.length;i++) await client.query("INSERT INTO product_images (product_id,image_url,display_order) VALUES ($1,$2,$3)", [req.params.id,product.imageUrls[i],i]);
    await client.query("COMMIT");
    return res.json({ success:true, message:"تم تعديل المنتج", product:r.rows[0] });
  } catch (e) {
    if (client) { try { await client.query("ROLLBACK"); } catch {} }
    console.error("Update product error:", e.message);
    return res.status(500).json({ success:false, message:"تعذر تعديل المنتج" });
  } finally { if (client) client.release(); }
});

router.delete("/products/:id", async (req, res) => {
  if (!uuid(req.params.id)) return res.status(400).json({ success:false, message:"معرّف المنتج غير صحيح" });
  const pool = req.app.locals.pool;
  let client;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    const store = await sellerStore(client, req.user.id);
    if (!store) { await client.query("ROLLBACK"); return res.status(404).json({ success:false, message:"لم يتم العثور على متجرك" }); }
    const result = await client.query(
      "DELETE FROM products WHERE id=$1 AND store_id=$2 RETURNING id,name",
      [req.params.id,store.id]
    );
    if (!result.rows.length) { await client.query("ROLLBACK"); return res.status(404).json({ success:false, message:"المنتج غير موجود في متجرك" }); }
    await client.query("COMMIT");
    return res.json({ success:true, message:"تم حذف المنتج. تفاصيل الطلبات السابقة محفوظة.", product:result.rows[0] });
  } catch (e) {
    if (client) { try { await client.query("ROLLBACK"); } catch {} }
    console.error("Delete product error:", e.message);
    return res.status(500).json({ success:false, message:"تعذر حذف المنتج" });
  } finally { if (client) client.release(); }
});

router.patch("/products/:id/status", async (req, res) => {
  const status = req.body?.status;
  if (!uuid(req.params.id) || !["active","inactive"].includes(status)) {
    return res.status(400).json({ success:false, message:"بيانات حالة المنتج غير صحيحة" });
  }
  try {
    const store = await sellerStore(req.app.locals.pool, req.user.id);
    if (!store) return res.status(404).json({ success:false, message:"لم يتم العثور على متجرك" });
    const result = await req.app.locals.pool.query(
      "UPDATE products SET product_status=$1,updated_at=NOW() WHERE id=$2 AND store_id=$3 RETURNING id,product_status",
      [status,req.params.id,store.id]
    );
    if (!result.rows.length) return res.status(404).json({ success:false, message:"المنتج غير موجود في متجرك" });
    return res.json({ success:true, message:status === "active" ? "تم نشر المنتج" : "تم إخفاء المنتج", product:result.rows[0] });
  } catch (error) {
    console.error("Product status update error:",error.message);
    return res.status(500).json({ success:false, message:"تعذر تحديث حالة المنتج" });
  }
});

module.exports = router;
