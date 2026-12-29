
require("dotenv").config();

const express = require("express");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const path = require("path");
const { Pool } = require("pg");

const authRoutes = require("./routes/auth");
const customerRoutes = require("./routes/customer");
const catalogRoutes = require("./routes/catalog");
const sellerRoutes = require("./routes/seller");
const sellerExtraRoutes = require("./routes/seller-extra");
const orderRoutes = require("./routes/orders");
const adminRoutes = require("./routes/admin");
const notificationRoutes = require("./routes/notifications");

const app = express();
// Render runs behind one trusted reverse proxy.
app.set("trust proxy", 1);
const PORT = process.env.PORT || 10000;

// الاتصال بقاعدة البيانات عند توفير DATABASE_URL
const pool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl:
        process.env.NODE_ENV === "production"
          ? { rejectUnauthorized: false }
          : undefined,
      max: 5,
      connectionTimeoutMillis: 10000
    })
  : null;

app.locals.pool = pool;

// إعدادات الحماية مع السماح بالسكريبتات والأنماط
// الموجودة داخل صفحات HTML الحالية
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        scriptSrcAttr: ["'unsafe-inline'"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        imgSrc: ["'self'", "data:", "https:"],
        connectSrc: ["'self'", "https://api.cloudinary.com"],
        fontSrc: ["'self'", "data:", "https:"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"]
      }
    }
  })
);

app.use(express.json({ limit: "1mb" }));

// حماية عامة لجميع مسارات API
app.use(
  "/api/",
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 200,
    standardHeaders: "draft-7",
    legacyHeaders: false
  })
);

// حماية إضافية لمسارات الحسابات
app.use(
  "/api/auth",
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: "draft-7",
    legacyHeaders: false
  })
);

// ربط نظام التسجيل والدخول
app.use("/api/auth", authRoutes);
app.use("/api/customer", customerRoutes);
app.use("/api/notifications", notificationRoutes);

// ربط واجهة المتاجر والمنتجات
app.use("/api/catalog", catalogRoutes);

// ربط لوحة التاجر وإدارة المنتجات
app.use("/api/seller", sellerRoutes);
app.use("/api/seller", sellerExtraRoutes);

// حماية إضافية لإنشاء الطلبات وتتبعها من الإغراق
app.use("/api/orders", rateLimit({ windowMs: 15 * 60 * 1000, limit: 40, standardHeaders: "draft-7", legacyHeaders: false }));

// ربط نظام الطلبات والتتبع وإدارة حالات الطلب
app.use("/api/orders", orderRoutes);
app.use("/api/admin/setup", rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: "draft-7", legacyHeaders: false }));
app.use("/api/admin/password-reset", rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: "draft-7", legacyHeaders: false }));
app.use("/api/admin", adminRoutes);

// تهيئة التصنيفات الأساسية بشكل آمن دون حذف أو استبدال بيانات موجودة
async function seedCategories() {
  if (!pool) return;
  const categories = [
    ["food", "الحلويات والمأكولات"],
    ["clothing", "الملابس والخياطة"],
    ["beauty", "العطور والتجميل"],
    ["gifts", "الهدايا والتغليف"],
    ["crafts", "الصناعات التقليدية"],
    ["electronics", "الإلكترونيات"],
    ["home", "الأثاث والمنزل"],
    ["services", "خدمات متنوعة"],
    ["other", "أخرى"]
  ];
  try {
    await pool.query("CREATE TABLE IF NOT EXISTS push_subscriptions (id BIGSERIAL PRIMARY KEY, user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");
    await pool.query("ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS sound_enabled BOOLEAN NOT NULL DEFAULT TRUE, ADD COLUMN IF NOT EXISTS vibration_enabled BOOLEAN NOT NULL DEFAULT TRUE");
    await pool.query("CREATE TABLE IF NOT EXISTS fcm_devices (id BIGSERIAL PRIMARY KEY, user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, token TEXT NOT NULL UNIQUE, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");
    await pool.query("CREATE INDEX IF NOT EXISTS fcm_devices_user_id_idx ON fcm_devices(user_id)");
    await pool.query("CREATE INDEX IF NOT EXISTS push_subscriptions_user_id_idx ON push_subscriptions(user_id)");
    await pool.query("ALTER TABLE stores ADD COLUMN IF NOT EXISTS theme_primary VARCHAR(7) NOT NULL DEFAULT '#58317d', ADD COLUMN IF NOT EXISTS theme_secondary VARCHAR(7) NOT NULL DEFAULT '#241437', ADD COLUMN IF NOT EXISTS theme_accent VARCHAR(7) NOT NULL DEFAULT '#d7b36a'");
    await pool.query("ALTER TABLE stores ADD COLUMN IF NOT EXISTS delivery_fee NUMERIC(12,2) NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS delivery_enabled BOOLEAN NOT NULL DEFAULT TRUE, ADD COLUMN IF NOT EXISTS pickup_enabled BOOLEAN NOT NULL DEFAULT TRUE");
    const ordersTable = await pool.query("SELECT to_regclass('public.orders') AS table_name");
    if (ordersTable.rows[0]?.table_name) {
      const deliveryConstraint = await pool.query("SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conrelid='public.orders'::regclass AND conname='orders_delivery_method_check'");
      if (!deliveryConstraint.rows.length || !deliveryConstraint.rows[0].definition.includes("pickup")) {
        await pool.query("ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_delivery_method_check");
        await pool.query("ALTER TABLE orders ADD CONSTRAINT orders_delivery_method_check CHECK (delivery_method IN ('direct','company','pickup'))");
      }
    }
    for (const [slug, name] of categories) {
      await pool.query(
        "INSERT INTO categories (slug,name,is_active) VALUES ($1,$2,TRUE) ON CONFLICT (slug) DO NOTHING",
        [slug, name]
      );
    }
  } catch (error) {
    console.error("Category initialization failed:", error.message);
  }
}
app.locals.categorySeed = seedCategories();

// فحص الخادم وقاعدة البيانات
app.get("/api/health", async (req, res) => {
  let database = "not_configured";

  if (pool) {
    try {
      const check = await pool.query("SELECT to_regclass('public.users') AS users, to_regclass('public.user_sessions') AS user_sessions, to_regclass('public.categories') AS categories, to_regclass('public.stores') AS stores, to_regclass('public.products') AS products, to_regclass('public.product_images') AS product_images, to_regclass('public.orders') AS orders, to_regclass('public.order_items') AS order_items, to_regclass('public.order_status_history') AS order_status_history, to_regclass('public.notifications') AS notifications, to_regclass('public.reviews') AS reviews, to_regclass('public.subscriptions') AS subscriptions, to_regclass('public.delivery_partners') AS delivery_partners, to_regclass('public.delivery_shipments') AS delivery_shipments, to_regclass('public.favorites') AS favorites, to_regclass('public.push_subscriptions') AS push_subscriptions, to_regclass('public.fcm_devices') AS fcm_devices");
      const schema = check.rows[0];
      database = Object.values(schema).every(Boolean) ? "connected" : "schema_missing";
    } catch (error) {
      console.error("Database health check failed:", error.message);
      database = "disconnected";
    }
  }

  return res.status(database !== "connected" ? 503 : 200).json({
    success: database === "connected",
    application: "MACHROUI",
    server: "running",
    database
  });
});

// الصفحة التعريفية للـ API
app.get("/api", (req, res) => {
  return res.json({
    success: true,
    message: "مرحباً بك في واجهة MACHROUI البرمجية"
  });
});

// Social preview endpoint: crawlers receive the product and store title before redirecting visitors.
function shareEscape(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[ch]));
}
app.get("/share/product/:id", async (req, res) => {
  const productId = req.params.id;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(productId) || !pool) return res.status(404).send("Product not found");
  try {
    const result = await pool.query(
      "SELECT p.id,p.name,p.description,p.price,s.name AS store_name,s.slug,(SELECT pi.image_url FROM product_images pi WHERE pi.product_id=p.id ORDER BY pi.display_order LIMIT 1) AS image_url FROM products p JOIN stores s ON s.id=p.store_id WHERE p.id=$1 AND p.product_status='active' AND s.store_status='active' LIMIT 1",
      [productId]
    );
    if (!result.rows.length) return res.status(404).send("Product not found");
    const product = result.rows[0];
    const origin = req.protocol + "://" + req.get("host");
    const destination = origin + "/store.html?slug=" + encodeURIComponent(product.slug) + "&product_id=" + encodeURIComponent(product.id);
    const shareUrl = origin + "/share/product/" + encodeURIComponent(product.id);
    const title = product.name + " — " + product.store_name;
    const description = product.description || ("اكتشف " + product.name + " في متجر " + product.store_name + " على منصة مشروعي.");
    const imageUrl = product.image_url || (origin + "/favicon.svg");
    res.set("Cache-Control", "public, max-age=300");
    return res.type("html").send("<!doctype html><html lang=\"ar\" dir=\"rtl\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>" + shareEscape(title) + "</title><meta name=\"description\" content=\"" + shareEscape(description) + "\"><meta property=\"og:type\" content=\"product\"><meta property=\"og:locale\" content=\"ar_DZ\"><meta property=\"og:site_name\" content=\"مشروعي\"><meta property=\"og:title\" content=\"" + shareEscape(title) + "\"><meta property=\"og:description\" content=\"" + shareEscape(description) + "\"><meta property=\"og:image\" content=\"" + shareEscape(imageUrl) + "\"><meta property=\"og:url\" content=\"" + shareEscape(shareUrl) + "\"><meta name=\"twitter:card\" content=\"summary_large_image\"><meta name=\"twitter:title\" content=\"" + shareEscape(title) + "\"><meta name=\"twitter:description\" content=\"" + shareEscape(description) + "\"><meta name=\"twitter:image\" content=\"" + shareEscape(imageUrl) + "\"><meta http-equiv=\"refresh\" content=\"0;url=" + shareEscape(destination) + "\"></head><body><p>جارٍ فتح المنتج: <a href=\"" + shareEscape(destination) + "\">" + shareEscape(title) + "</a></p><script>location.replace(" + JSON.stringify(destination) + ");</script></body></html>");
  } catch (error) {
    console.error("Product share preview error:", error.message);
    return res.status(500).send("Unable to open product");
  }
});

// روابط المتاجر القصيرة والسهلة للمشاركة.
app.get("/s/:slug", async (req, res, next) => {
  if (!pool) return res.status(503).send("الخدمة غير متاحة حالياً");
  const slug = String(req.params.slug || "").trim().toLowerCase();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return res.status(404).sendFile(path.join(publicDirectory, "404.html"));
  try {
    const found = await pool.query("SELECT slug FROM stores WHERE slug=$1 AND store_status='active' LIMIT 1", [slug]);
    if (!found.rows.length) return res.status(404).sendFile(path.join(publicDirectory, "404.html"));
    return res.redirect(302, "/store.html?slug=" + encodeURIComponent(slug));
  } catch (error) {
    console.error("Short store link error:", error.message);
    return res.status(500).send("تعذر فتح المتجر حالياً");
  }
});

// تقديم صفحات الموقع من مجلد public فقط
const publicDirectory = path.join(__dirname, "public");

app.use(
  express.static(publicDirectory, {
    index: "index.html",
    dotfiles: "deny",
    fallthrough: true,
    maxAge: 0
  })
);

// صفحة 404 مخصصة للزوار، مع إبقاء استجابات API بصيغة JSON.
app.use((req, res) => {
  if (req.path.startsWith("/api/")) {
    return res.status(404).json({ success:false, message:"المسار المطلوب غير موجود" });
  }
  return res.status(404).sendFile(path.join(publicDirectory, "404.html"), error => {
    if (error && !res.headersSent) res.status(404).type("text").send("الصفحة غير موجودة");
  });
});

// معالجة الأخطاء
app.use((error, req, res, next) => {
  console.error("Server error:", error.message);

  if (res.headersSent) {
    return next(error);
  }

  return res.status(500).json({
    success: false,
    message: "حدث خطأ داخلي في الخادم"
  });
});

// تشغيل الخادم
const server = app.listen(PORT, () => {
  console.log(`MACHROUI server running on port ${PORT}`);
});

// إغلاق الاتصالات بطريقة آمنة
async function shutdown() {
  console.log("Shutting down MACHROUI server...");

  server.close(async () => {
    try {
      if (pool) {
        await pool.end();
      }

      process.exit(0);
    } catch (error) {
      console.error("Shutdown error:", error.message);
      process.exit(1);
    }
  });
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
