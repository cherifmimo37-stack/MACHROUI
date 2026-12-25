const express = require("express");
const crypto = require("crypto");
const { requireAuth, requireRole } = require("../middleware/auth");
const { hashPassword, createSessionToken, hashSessionToken } = require("../utils/security");
const { normalizePhone, cleanText } = require("../utils/validation");
const router = express.Router();

function setCookie(res, token) {
  const production = process.env.NODE_ENV === "production";
  res.setHeader("Set-Cookie", [
    "machroui_session=" + encodeURIComponent(token),
    "HttpOnly", "Path=/", "SameSite=Strict",
    "Max-Age=2592000", ...(production ? ["Secure"] : [])
  ].join("; "));
}

// إنشاء أول مدير فقط بمفتاح سري يضاف إلى متغيرات بيئة Render
router.post("/setup", async (req, res) => {
  const pool = req.app.locals.pool;
  const configuredKey = process.env.ADMIN_SETUP_KEY;
  const suppliedKey = typeof req.body?.setup_key === "string" ? req.body.setup_key : "";
  if (!pool) return res.status(503).json({ success:false, message:"قاعدة البيانات غير متصلة" });
  if (!configuredKey || configuredKey.length < 32 || !suppliedKey) return res.status(403).json({ success:false, message:"إعداد المدير غير مفعّل" });
  const a = Buffer.from(configuredKey);
  const b = Buffer.from(suppliedKey);
  if (a.length !== b.length || !crypto.timingSafeEqual(a,b)) {
    return res.status(403).json({ success:false, message:"مفتاح الإعداد غير صحيح" });
  }
  const fullName = cleanText(req.body?.full_name,80);
  const phone = normalizePhone(req.body?.phone);
  const password = req.body?.password;
  if (fullName.length < 3 || !phone || typeof password !== "string" || password.length < 12 || password.length > 128) {
    return res.status(400).json({ success:false, message:"أدخل اسماً صحيحاً ورقم هاتف وكلمة مرور من 12 حرفاً على الأقل" });
  }
  let client;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(2026121201)");
    const count = await client.query("SELECT COUNT(*)::int AS total FROM users WHERE role='admin'");
    if (count.rows[0].total > 0) {
      await client.query("ROLLBACK");
      return res.status(409).json({ success:false, message:"تم إنشاء حساب المدير مسبقاً" });
    }
    const hash = await hashPassword(password);
    const user = await client.query(
      "INSERT INTO users (full_name,phone,password_hash,role,account_status) VALUES ($1,$2,$3,'admin','active') RETURNING id,full_name,phone,role",
      [fullName,phone,hash]
    );
    const token = createSessionToken();
    await client.query(
      "INSERT INTO user_sessions (user_id,token_hash,expires_at) VALUES ($1,$2,NOW()+INTERVAL '30 days')",
      [user.rows[0].id,hashSessionToken(token)]
    );
    await client.query("COMMIT");
    setCookie(res,token);
    return res.status(201).json({ success:true, message:"تم إنشاء حساب المدير بنجاح", user:user.rows[0] });
  } catch (e) {
    if (client) { try { await client.query("ROLLBACK"); } catch {} }
    if (e.code === "23505") return res.status(409).json({ success:false, message:"رقم الهاتف مستخدم مسبقاً" });
    console.error("Admin setup error:",e.message);
    return res.status(500).json({ success:false, message:"تعذر إنشاء حساب المدير" });
  } finally { if (client) client.release(); }
});


router.get("/setup-status", async (req,res) => {
  const pool = req.app.locals.pool;
  if (!pool) return res.status(503).json({success:false,message:"قاعدة البيانات غير متصلة حالياً"});
  try {
    const r = await pool.query("SELECT EXISTS(SELECT 1 FROM users WHERE role='admin') AS has_admin");
    return res.json({success:true,setup_available:!r.rows[0].has_admin && typeof process.env.ADMIN_SETUP_KEY === "string" && process.env.ADMIN_SETUP_KEY.length >= 32});
  } catch(e) {
    console.error("Admin setup status error:",e.message);
    return res.status(500).json({success:false,message:"تعذر التحقق من إعداد الإدارة"});
  }
});

// استعادة كلمة مرور المدير بمفتاح مؤقت يضبطه مالك المشروع في Render.
// احذف ADMIN_PASSWORD_RESET_KEY من Render فور نجاح العملية لتعطيل هذا المسار.
router.post("/password-reset", async (req, res) => {
  const pool = req.app.locals.pool;
  const configuredKey = process.env.ADMIN_PASSWORD_RESET_KEY;
  const suppliedKey = typeof req.body?.reset_key === "string" ? req.body.reset_key : "";
  if (!pool) return res.status(503).json({ success:false, message:"قاعدة البيانات غير متصلة" });
  if (!configuredKey || configuredKey.length < 32 || !suppliedKey) {
    return res.status(403).json({ success:false, message:"استعادة كلمة المرور غير مفعّلة" });
  }
  const expected = Buffer.from(configuredKey);
  const supplied = Buffer.from(suppliedKey);
  if (expected.length !== supplied.length || !crypto.timingSafeEqual(expected, supplied)) {
    return res.status(403).json({ success:false, message:"مفتاح الاستعادة غير صحيح" });
  }
  const phone = normalizePhone(req.body?.phone);
  const password = req.body?.new_password;
  if (!phone || typeof password !== "string" || password.length < 12 || password.length > 128) {
    return res.status(400).json({ success:false, message:"أدخل رقم الهاتف المسجل وكلمة مرور جديدة من 12 حرفاً على الأقل" });
  }
  let client;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(2026122501)");
    const hash = await hashPassword(password);
    const updated = await client.query(
      "UPDATE users SET password_hash=$1,updated_at=NOW() WHERE phone=$2 AND role='admin' AND account_status='active' RETURNING id",
      [hash, phone]
    );
    if (!updated.rows.length) {
      await client.query("ROLLBACK");
      return res.status(404).json({ success:false, message:"لم يتم العثور على حساب مدير نشط بهذا الرقم" });
    }
    await client.query("DELETE FROM user_sessions WHERE user_id=$1", [updated.rows[0].id]);
    await client.query("COMMIT");
    return res.json({ success:true, message:"تم تغيير كلمة المرور. يمكنك الآن تسجيل الدخول بالكلمة الجديدة." });
  } catch (e) {
    if (client) { try { await client.query("ROLLBACK"); } catch {} }
    console.error("Admin password reset error:", e.message);
    return res.status(500).json({ success:false, message:"تعذر تغيير كلمة المرور حالياً" });
  } finally {
    if (client) client.release();
  }
});

router.use((req,res,next) => requireAuth(req.app.locals.pool)(req,res,next));
router.use(requireRole("admin"));

router.get("/overview", async (req,res) => {
  try {
    const r = await req.app.locals.pool.query(
      "SELECT (SELECT COUNT(*)::int FROM users WHERE role='seller') AS sellers,(SELECT COUNT(*)::int FROM users WHERE role='customer') AS customers,(SELECT COUNT(*)::int FROM stores) AS stores,(SELECT COUNT(*)::int FROM stores WHERE store_status='active') AS active_stores,(SELECT COUNT(*)::int FROM products) AS products,(SELECT COUNT(*)::int FROM orders) AS orders,(SELECT COUNT(*)::int FROM orders WHERE status IN ('new','awaiting_confirmation')) AS pending_orders"
    );
    return res.json({success:true,overview:r.rows[0]});
  } catch(e) {
    console.error("Admin overview error:",e.message);
    return res.status(500).json({success:false,message:"تعذر تحميل الإحصائيات"});
  }
});

router.get("/stores", async (req,res) => {
  try {
    const r = await req.app.locals.pool.query(
      "SELECT s.id,s.name,s.slug,s.wilaya,s.commune,s.store_status,s.created_at,u.full_name,u.phone,c.name AS category,(SELECT COUNT(*)::int FROM products p WHERE p.store_id=s.id) AS products_count FROM stores s JOIN users u ON u.id=s.owner_user_id LEFT JOIN categories c ON c.id=s.category_id ORDER BY s.created_at DESC LIMIT 200"
    );
    return res.json({success:true,stores:r.rows});
  } catch(e) {
    console.error("Admin stores error:",e.message);
    return res.status(500).json({success:false,message:"تعذر تحميل المتاجر"});
  }
});

router.patch("/stores/:id/status", async (req,res) => {
  const status = req.body?.status;
  if (!["active","suspended","closed","pending"].includes(status)) return res.status(400).json({success:false,message:"حالة المتجر غير صحيحة"});
  try {
    const r = await req.app.locals.pool.query(
      "UPDATE stores SET store_status=$1,updated_at=NOW() WHERE id=$2 RETURNING id,name,store_status",
      [status,req.params.id]
    );
    if (!r.rows.length) return res.status(404).json({success:false,message:"المتجر غير موجود"});
    return res.json({success:true,store:r.rows[0]});
  } catch(e) {
    console.error("Admin update store error:",e.message);
    return res.status(500).json({success:false,message:"تعذر تحديث المتجر"});
  }
});

router.get("/orders", async (req,res) => {
  try {
    const r = await req.app.locals.pool.query(
      "SELECT o.id,o.order_number,o.customer_name,o.customer_phone,o.status,o.total_amount,o.wilaya,o.commune,o.created_at,s.name AS store_name FROM orders o JOIN stores s ON s.id=o.store_id ORDER BY o.created_at DESC LIMIT 200"
    );
    return res.json({success:true,orders:r.rows});
  } catch(e) {
    console.error("Admin orders error:",e.message);
    return res.status(500).json({success:false,message:"تعذر تحميل الطلبات"});
  }
});


router.get("/products", async (req,res) => {
  try {
    const r = await req.app.locals.pool.query(
      "SELECT p.id,p.name,p.description,p.price,p.stock_quantity,p.product_status,p.created_at,s.name AS store_name,s.slug AS store_slug,u.full_name AS seller_name,c.name AS category,(SELECT pi.image_url FROM product_images pi WHERE pi.product_id=p.id ORDER BY pi.display_order LIMIT 1) AS image_url FROM products p JOIN stores s ON s.id=p.store_id JOIN users u ON u.id=s.owner_user_id LEFT JOIN categories c ON c.id=p.category_id ORDER BY p.created_at DESC LIMIT 300"
    );
    return res.json({success:true,products:r.rows});
  } catch(e) {
    console.error("Admin products error:",e.message);
    return res.status(500).json({success:false,message:"تعذر تحميل المنتجات"});
  }
});

router.patch("/products/:id/status", async (req,res) => {
  const id=req.params.id,status=req.body?.status;
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id) || !["active","inactive"].includes(status))
    return res.status(400).json({success:false,message:"بيانات المنتج أو الحالة غير صحيحة"});
  try {
    const r=await req.app.locals.pool.query(
      "UPDATE products SET product_status=$1,updated_at=NOW() WHERE id=$2 RETURNING id,name,product_status",
      [status,id]
    );
    if(!r.rows.length)return res.status(404).json({success:false,message:"المنتج غير موجود"});
    return res.json({success:true,product:r.rows[0],message:status==="active"?"تم نشر المنتج":"تم إخفاء المنتج من المنصة"});
  } catch(e) {
    console.error("Admin product status error:",e.message);
    return res.status(500).json({success:false,message:"تعذر تحديث حالة المنتج"});
  }
});

router.get("/users", async (req,res) => {
  try {
    const r = await req.app.locals.pool.query(
      "SELECT id,full_name,phone,role,account_status,created_at FROM users WHERE role<>'admin' ORDER BY created_at DESC LIMIT 300"
    );
    return res.json({success:true,users:r.rows});
  } catch(e) {
    console.error("Admin users error:",e.message);
    return res.status(500).json({success:false,message:"تعذر تحميل الحسابات"});
  }
});

router.patch("/users/:id/status", async (req,res) => {
  const status = req.body?.status;
  if (!["active","suspended","pending"].includes(status)) return res.status(400).json({success:false,message:"حالة الحساب غير صحيحة"});
  try {
    const r = await req.app.locals.pool.query(
      "UPDATE users SET account_status=$1,updated_at=NOW() WHERE id=$2 AND role<>'admin' RETURNING id,full_name,role,account_status",
      [status,req.params.id]
    );
    if (!r.rows.length) return res.status(404).json({success:false,message:"الحساب غير موجود"});
    if (status !== "active") {
      await req.app.locals.pool.query("DELETE FROM user_sessions WHERE user_id=$1",[req.params.id]);
      if (r.rows[0].role === "seller") {
        await req.app.locals.pool.query("UPDATE stores SET store_status='suspended',updated_at=NOW() WHERE owner_user_id=$1",[req.params.id]);
      }
    }
    return res.json({success:true,user:r.rows[0]});
  } catch(e) {
    console.error("Admin update user error:",e.message);
    return res.status(500).json({success:false,message:"تعذر تحديث الحساب"});
  }
});

module.exports = router;
