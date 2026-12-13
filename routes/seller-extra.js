const express = require("express");
const crypto = require("crypto");
const { requireAuth, requireRole } = require("../middleware/auth");
const router = express.Router();

router.use((req, res, next) => requireAuth(req.app.locals.pool)(req, res, next));
router.use(requireRole("seller"));

router.get("/store", async (req, res) => {
  try {
    const r = await req.app.locals.pool.query(
      "SELECT s.id,s.name,s.slug,s.description,s.wilaya,s.commune,s.phone,s.logo_url,s.cover_url,s.theme_primary,s.theme_secondary,s.theme_accent,s.delivery_fee,s.delivery_enabled,s.pickup_enabled,s.store_status,c.name AS category FROM stores s LEFT JOIN categories c ON c.id=s.category_id WHERE s.owner_user_id=$1 LIMIT 1",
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
  const logoUrl = typeof req.body?.logo_url === "string" ? req.body.logo_url.trim() : "";
  const coverUrl = typeof req.body?.cover_url === "string" ? req.body.cover_url.trim() : "";
  const primary = req.body?.theme_primary ?? "#58317d";
  const secondary = req.body?.theme_secondary ?? "#241437";
  const accent = req.body?.theme_accent ?? "#d7b36a";
  const deliveryFee = req.body?.delivery_fee === undefined ? 0 : Number(req.body.delivery_fee);
  const deliveryEnabled = req.body?.delivery_enabled !== false;
  const pickupEnabled = req.body?.pickup_enabled !== false;
  const validColor = value => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
  const validImage = value => !value || (value.length <= 1000 && value.startsWith("https://"));
  if (name.length < 2 || !validColor(primary) || !validColor(secondary) || !validColor(accent) || !validImage(logoUrl) || !validImage(coverUrl) || !Number.isFinite(deliveryFee) || deliveryFee < 0 || deliveryFee > 100000 || (!deliveryEnabled && !pickupEnabled)) return res.status(400).json({success:false,message:"تحقق من اسم المتجر والألوان وروابط الصور"});
  try {
    const r = await req.app.locals.pool.query("UPDATE stores SET name=$1,description=$2,phone=$3,logo_url=$4,cover_url=$5,theme_primary=$6,theme_secondary=$7,theme_accent=$8,delivery_fee=$9,delivery_enabled=$10,pickup_enabled=$11,updated_at=NOW() WHERE owner_user_id=$12 RETURNING id,name,slug,description,wilaya,commune,phone,logo_url,cover_url,theme_primary,theme_secondary,theme_accent,delivery_fee,delivery_enabled,pickup_enabled,store_status",[name,description,phone,logoUrl,coverUrl,primary,secondary,accent,deliveryFee,deliveryEnabled,pickupEnabled,req.user.id]);
    if (!r.rows.length) return res.status(404).json({success:false,message:"لم يتم العثور على متجرك"});
    return res.json({success:true,message:"تم حفظ هوية المتجر بنجاح",store:r.rows[0]});
  } catch (e) {
    console.error("Update store error:",e.message);
    return res.status(500).json({success:false,message:"تعذر حفظ إعدادات المتجر"});
  }
});

/* Signed direct uploads: the API secret never leaves the server. */
router.post("/media/sign",(req,res)=>{
  // Trim copied dashboard values to avoid invisible spaces/newlines breaking signatures.
  const cloudName=String(process.env.CLOUDINARY_CLOUD_NAME || "").trim();
  const apiKey=String(process.env.CLOUDINARY_API_KEY || "").trim();
  const apiSecret=String(process.env.CLOUDINARY_API_SECRET || "").trim();
  if(!cloudName||!apiKey||!apiSecret) return res.status(503).json({success:false,message:"خدمة رفع الصور غير مهيأة بعد. يلزم إعداد تخزين الصور."});
  const purpose=req.body?.purpose;
  if(!["product","logo","cover"].includes(purpose)) return res.status(400).json({success:false,message:"نوع الصورة غير صحيح"});
  const timestamp=Math.floor(Date.now()/1000);
  const folder="machroui/"+req.user.id+"/"+(purpose==="product"?"products":"store");
  const allowedFormats="jpg,png,webp";
  // Cloudinary signs every upload parameter except file, api_key, cloud_name and resource_type.
  // Sort parameter names before building the canonical string.
  const paramsToSign={allowed_formats:allowedFormats,folder,timestamp};
  const stringToSign=Object.keys(paramsToSign).sort().map(key=>key+"="+paramsToSign[key]).join("&");
  const signature=crypto.createHash("sha1").update(stringToSign+apiSecret,"utf8").digest("hex");
  return res.json({success:true,cloud_name:cloudName,api_key:apiKey,timestamp,folder,signature,allowed_formats:allowedFormats,max_file_bytes:5242880});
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
