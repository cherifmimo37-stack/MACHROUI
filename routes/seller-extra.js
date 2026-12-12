const express = require("express");
const { requireAuth, requireRole } = require("../middleware/auth");
const router = express.Router();

router.use((req, res, next) => requireAuth(req.app.locals.pool)(req, res, next));
router.use(requireRole("seller"));

router.get("/store", async (req, res) => {
  try {
    const r = await req.app.locals.pool.query(
      "SELECT s.id,s.name,s.slug,s.description,s.wilaya,s.commune,s.phone,s.logo_url,s.cover_url,s.store_status,c.name AS category FROM stores s LEFT JOIN categories c ON c.id=s.category_id WHERE s.owner_user_id=$1 LIMIT 1",
      [req.user.id]
    );
    if (!r.rows.length) return res.status(404).json({ success:false, message:"لم يتم العثور على متجرك" });
    return res.json({ success:true, store:r.rows[0] });
  } catch (e) {
    console.error("Seller store error:", e.message);
    return res.status(500).json({ success:false, message:"تعذر تحميل بيانات المتجر" });
  }
});

router.patch("/store", async (req, res) => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim().slice(0,150) : "";
  const description = typeof req.body?.description === "string" ? req.body.description.trim().slice(0,1500) : "";
  const phone = typeof req.body?.phone === "string" ? req.body.phone.trim().slice(0,20) : "";
  if (name.length < 2) return res.status(400).json({ success:false, message:"اسم المشروع غير صحيح" });
  try {
    const r = await req.app.locals.pool.query(
      "UPDATE stores SET name=$1,description=$2,phone=$3,updated_at=NOW() WHERE owner_user_id=$4 RETURNING id,name,slug,description,wilaya,commune,phone,store_status",
      [name,description,phone,req.user.id]
    );
    if (!r.rows.length) return res.status(404).json({ success:false, message:"لم يتم العثور على متجرك" });
    return res.json({ success:true, message:"تم حفظ بيانات المتجر", store:r.rows[0] });
  } catch (e) {
    console.error("Update store error:", e.message);
    return res.status(500).json({ success:false, message:"تعذر حفظ بيانات المتجر" });
  }
});

router.get("/notifications", async (req, res) => {
  try {
    const r = await req.app.locals.pool.query(
      "SELECT id,title,message,notification_type,related_order_id,is_read,created_at FROM notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50",
      [req.user.id]
    );
    return res.json({ success:true, notifications:r.rows });
  } catch (e) {
    console.error("Seller notifications error:", e.message);
    return res.status(500).json({ success:false, message:"تعذر تحميل الإشعارات" });
  }
});

router.patch("/notifications/:id/read", async (req, res) => {
  try {
    const r = await req.app.locals.pool.query(
      "UPDATE notifications SET is_read=TRUE WHERE id=$1 AND user_id=$2 RETURNING id",
      [req.params.id,req.user.id]
    );
    if (!r.rows.length) return res.status(404).json({ success:false, message:"الإشعار غير موجود" });
    return res.json({ success:true });
  } catch (e) {
    console.error("Read notification error:", e.message);
    return res.status(500).json({ success:false, message:"تعذر تحديث الإشعار" });
  }
});

module.exports = router;
