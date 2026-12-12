
const express = require("express");

const router = express.Router();

// عرض المتاجر والبحث والتصفية
router.get("/stores", async (req, res) => {
  const pool = req.app.locals.pool;

  if (!pool) {
    return res.status(503).json({
      success: false,
      message: "الخدمة غير متاحة حالياً"
    });
  }

  try {
    const search = String(req.query.search || "").trim().slice(0, 100);
    const wilaya = String(req.query.wilaya || "").trim().slice(0, 50);
    const category = String(req.query.category || "").trim().slice(0, 60);

    const limit = Math.min(
      Math.max(parseInt(req.query.limit, 10) || 20, 1),
      30
    );

    const offset = Math.max(
      parseInt(req.query.offset, 10) || 0,
      0
    );

    const result = await pool.query(
      `SELECT
         s.id,
         s.name,
         s.slug,
         s.description,
         c.name AS category,
         c.slug AS category_slug,
         s.wilaya,
         s.commune,
         s.logo_url,
         s.cover_url,
         COUNT(p.id)::int AS products_count
       FROM stores s
       LEFT JOIN categories c
         ON c.id = s.category_id
       LEFT JOIN products p
         ON p.store_id = s.id
        AND p.product_status = 'active'
       WHERE s.store_status = 'active'
         AND ($1 = '' OR s.name ILIKE '%' || $1 || '%' OR EXISTS (SELECT 1 FROM products p2 WHERE p2.store_id=s.id AND p2.product_status='active' AND p2.name ILIKE '%' || $1 || '%'))
         AND ($2 = '' OR s.wilaya = $2)
         AND (
           $3 = ''
           OR c.slug = $3
           OR c.name = $3
         )
       GROUP BY s.id, c.name, c.slug
       ORDER BY s.name ASC
       LIMIT $4 OFFSET $5`,
      [search, wilaya, category, limit, offset]
    );

    return res.json({
      success: true,
      stores: result.rows,
      pagination: {
        limit,
        offset,
        returned: result.rows.length
      }
    });
  } catch (error) {
    console.error("Stores listing error:", error.message);

    return res.status(500).json({
      success: false,
      message: "تعذر عرض المتاجر حالياً"
    });
  }
});

// معلومات متجر محدد
router.get("/stores/:slug", async (req, res) => {
  const pool = req.app.locals.pool;

  if (!pool) {
    return res.status(503).json({
      success: false,
      message: "الخدمة غير متاحة حالياً"
    });
  }

  try {
    const result = await pool.query(
      `SELECT
         s.id,
         s.name,
         s.slug,
         s.description,
         c.name AS category,
         c.slug AS category_slug,
         s.wilaya,
         s.commune,
         s.logo_url,
         s.cover_url,
         s.theme_primary,
         s.theme_secondary,
         s.theme_accent,
         s.delivery_fee,
         s.delivery_enabled,
         s.pickup_enabled,
         COALESCE((SELECT ROUND(AVG(rv.rating)::numeric,1) FROM reviews rv WHERE rv.store_id=s.id),0) AS average_rating,
         (SELECT COUNT(*)::int FROM reviews rv WHERE rv.store_id=s.id) AS review_count
       FROM stores s
       LEFT JOIN categories c
         ON c.id = s.category_id
       WHERE s.slug = $1
         AND s.store_status = 'active'
       LIMIT 1`,
      [req.params.slug]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "المتجر غير موجود"
      });
    }

    return res.json({
      success: true,
      store: result.rows[0]
    });
  } catch (error) {
    console.error("Store details error:", error.message);

    return res.status(500).json({
      success: false,
      message: "تعذر عرض المتجر حالياً"
    });
  }
});

// عرض منتجات متجر محدد

router.get("/stores/:slug/reviews",async(req,res)=>{
  const pool=req.app.locals.pool;
  if(!pool)return res.status(503).json({success:false,message:"الخدمة غير متاحة حالياً"});
  try{
    const result=await pool.query("SELECT rv.rating,rv.comment,rv.created_at,COALESCE(u.full_name,'زبون مشروعي') AS customer_name FROM reviews rv JOIN stores s ON s.id=rv.store_id LEFT JOIN users u ON u.id=rv.customer_user_id WHERE s.slug=$1 AND s.store_status='active' ORDER BY rv.created_at DESC LIMIT 30",[req.params.slug]);
    const summary=await pool.query("SELECT COALESCE(ROUND(AVG(rv.rating)::numeric,1),0) AS average_rating,COUNT(rv.id)::int AS review_count FROM stores s LEFT JOIN reviews rv ON rv.store_id=s.id WHERE s.slug=$1 AND s.store_status='active' GROUP BY s.id",[req.params.slug]);
    if(!summary.rows.length)return res.status(404).json({success:false,message:"المتجر غير موجود"});
    return res.json({success:true,reviews:result.rows,summary:summary.rows[0]});
  }catch(error){
    console.error("Store reviews error:",error.message);
    return res.status(500).json({success:false,message:"تعذر تحميل تقييمات المتجر"});
  }
});

router.get("/stores/:slug/products", async (req, res) => {
  const pool = req.app.locals.pool;

  if (!pool) {
    return res.status(503).json({
      success: false,
      message: "الخدمة غير متاحة حالياً"
    });
  }

  try {
    const storeResult = await pool.query(
      `SELECT id
       FROM stores
       WHERE slug = $1
         AND store_status = 'active'
       LIMIT 1`,
      [req.params.slug]
    );

    if (storeResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "المتجر غير موجود"
      });
    }

    const limit = Math.min(
      Math.max(parseInt(req.query.limit, 10) || 20, 1),
      30
    );

    const offset = Math.max(
      parseInt(req.query.offset, 10) || 0,
      0
    );

    const productsResult = await pool.query(
      `SELECT
         p.id,
         p.name,
         p.description,
         p.price,
         p.stock_quantity,
         (
           SELECT pi.image_url
           FROM product_images pi
           WHERE pi.product_id = p.id
           ORDER BY pi.display_order ASC
           LIMIT 1
         ) AS image_url,
         ARRAY(SELECT pi.image_url FROM product_images pi WHERE pi.product_id=p.id ORDER BY pi.display_order ASC) AS image_urls
       FROM products p
       WHERE p.store_id = $1
         AND p.product_status = 'active'
       ORDER BY p.created_at DESC
       LIMIT $2 OFFSET $3`,
      [storeResult.rows[0].id, limit, offset]
    );

    return res.json({
      success: true,
      products: productsResult.rows,
      pagination: {
        limit,
        offset,
        returned: productsResult.rows.length
      }
    });
  } catch (error) {
    console.error("Products listing error:", error.message);

    return res.status(500).json({
      success: false,
      message: "تعذر عرض المنتجات حالياً"
    });
  }
});


// التصنيفات النشطة لاستخدامها في البحث والتسجيل
router.get("/categories", async (req, res) => {
  const pool = req.app.locals.pool;
  if (!pool) return res.status(503).json({ success: false, message: "الخدمة غير متاحة حالياً" });
  try {
    const result = await pool.query(
      "SELECT id,name,slug FROM categories WHERE is_active=TRUE ORDER BY name ASC"
    );
    return res.json({ success: true, categories: result.rows });
  } catch (error) {
    console.error("Categories listing error:", error.message);
    return res.status(500).json({ success: false, message: "تعذر تحميل التصنيفات" });
  }
});

// المنتجات المنشورة عبر جميع المتاجر
router.get("/products", async (req, res) => {
  const pool = req.app.locals.pool;
  if (!pool) return res.status(503).json({ success: false, message: "الخدمة غير متاحة حالياً" });
  try {
    const search = String(req.query.search || "").trim().slice(0, 100);
    const category = String(req.query.category || "").trim().slice(0, 60);
    const wilaya = String(req.query.wilaya || "").trim().slice(0, 50);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 12, 1), 30);
    const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
    const result = await pool.query(
      `SELECT p.id,p.name,p.description,p.price,p.stock_quantity,
              s.name AS store_name,s.slug AS store_slug,s.wilaya,
              c.name AS category,
              (SELECT pi.image_url FROM product_images pi
                WHERE pi.product_id=p.id ORDER BY pi.display_order ASC LIMIT 1) AS image_url, ARRAY(SELECT pi.image_url FROM product_images pi WHERE pi.product_id=p.id ORDER BY pi.display_order ASC) AS image_urls
         FROM products p
         JOIN stores s ON s.id=p.store_id
         LEFT JOIN categories c ON c.id=p.category_id
        WHERE p.product_status='active' AND s.store_status='active'
          AND ($1='' OR p.name ILIKE '%' || $1 || '%' OR s.name ILIKE '%' || $1 || '%')
          AND ($2='' OR c.slug=$2 OR c.name=$2)
          AND ($3='' OR s.wilaya=$3)
        ORDER BY p.created_at DESC
        LIMIT $4 OFFSET $5`,
      [search, category, wilaya, limit, offset]
    );
    return res.json({ success: true, products: result.rows, pagination: { limit, offset, returned: result.rows.length } });
  } catch (error) {
    console.error("Catalog products error:", error.message);
    return res.status(500).json({ success: false, message: "تعذر تحميل المنتجات حالياً" });
  }
});


router.get("/products/:id", async (req, res) => {
  const pool = req.app.locals.pool;
  if (!pool) return res.status(503).json({ success:false, message:"الخدمة غير متاحة حالياً" });
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(req.params.id)) {
    return res.status(400).json({ success:false, message:"معرّف المنتج غير صحيح" });
  }
  try {
    const result = await pool.query(
      "SELECT p.id,p.name,p.description,p.price,p.stock_quantity,s.name AS store_name,s.slug AS store_slug,s.wilaya,s.delivery_fee,s.delivery_enabled,s.pickup_enabled,(SELECT pi.image_url FROM product_images pi WHERE pi.product_id=p.id ORDER BY pi.display_order LIMIT 1) AS image_url FROM products p JOIN stores s ON s.id=p.store_id WHERE p.id=$1 AND p.product_status='active' AND s.store_status='active' LIMIT 1",
      [req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ success:false, message:"المنتج غير متوفر حالياً" });
    return res.json({ success:true, product:result.rows[0] });
  } catch (error) {
    console.error("Product details error:",error.message);
    return res.status(500).json({ success:false, message:"تعذر تحميل بيانات المنتج" });
  }
});

module.exports = router;
