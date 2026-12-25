const express = require("express");
const multer = require("multer");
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
  const requestedSlug = typeof req.body?.slug === "string" ? req.body.slug.trim().toLowerCase() : "";
  const validSlug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(requestedSlug) && requestedSlug.length >= 3 && requestedSlug.length <= 50;
  if (req.body?.slug !== undefined && !validSlug) return res.status(400).json({success:false,message:"رابط المتجر يجب أن يحتوي على 3 إلى 50 حرفاً إنجليزياً صغيراً أو أرقاماً، ويمكن استعمال الشرطة (-) بين الكلمات."});
  try {
    const r = await req.app.locals.pool.query(
      "UPDATE stores SET name=$1,description=$2,phone=$3,logo_url=$4,cover_url=$5,theme_primary=$6,theme_secondary=$7,theme_accent=$8,delivery_fee=$9,delivery_enabled=$10,pickup_enabled=$11,slug=COALESCE(NULLIF($12,''),slug),updated_at=NOW() WHERE owner_user_id=$13 RETURNING id,name,slug,description,wilaya,commune,phone,logo_url,cover_url,theme_primary,theme_secondary,theme_accent,delivery_fee,delivery_enabled,pickup_enabled,store_status",
      [name,description,phone,logoUrl,coverUrl,primary,secondary,accent,deliveryFee,deliveryEnabled,pickupEnabled,requestedSlug,req.user.id]
    );
    if (!r.rows.length) return res.status(404).json({success:false,message:"لم يتم العثور على متجرك"});
    return res.json({success:true,message:"تم حفظ هوية المتجر بنجاح",store:r.rows[0]});
  } catch (e) {
    console.error("Update store error:",e.message);
    if (e.code === "23505") return res.status(409).json({success:false,message:"هذا الرابط مستخدم من متجر آخر. اختر رابطاً مختلفاً."});
    return res.status(500).json({success:false,message:"تعذر حفظ إعدادات المتجر"});
  }
});

/* Authenticated server-side image uploads. Secrets remain on Render. */
const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    if (!allowed.includes(file.mimetype)) return cb(new Error("اختر صورة JPG أو PNG أو WEBP فقط."));
    cb(null, true);
  }
});

function hasValidImageHeader(file) {
  const b = file.buffer;
  if (!b || b.length < 12) return false;
  const jpeg = b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  const png = b.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  const webp = b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP";
  return jpeg || png || webp;
}

// Verify ImageKit credentials without exposing keys or uploading a file.
router.get("/media/status", async (req, res) => {
  const privateKey = String(process.env.IMAGEKIT_PRIVATE_KEY || "").trim();
  if (!privateKey) {
    return res.status(503).json({ success:false, configured:false, message:"مفتاح ImageKit الخاص غير موجود في إعدادات Render." });
  }
  const auth = "Basic " + Buffer.from(privateKey + ":").toString("base64");
  let testFileId = null;
  try {
    // Test the exact server-side upload permission used by product/logo/cover uploads.
    // The old GET /v1/files check tested library listing permission, not upload permission.
    const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/S9sAAAAASUVORK5CYII=", "base64");
    const fileName = "machroui-upload-check-" + require("crypto").randomUUID() + ".png";
    const form = new FormData();
    form.append("file", new Blob([pixel], { type:"image/png" }), fileName);
    form.append("fileName", fileName);
    form.append("folder", "machroui/_system_checks");
    form.append("useUniqueFileName", "true");
    const check = await fetch("https://upload.imagekit.io/api/v1/files/upload", {
      method:"POST",
      headers:{ Authorization:auth },
      body:form,
      signal:AbortSignal.timeout(20000)
    });
    const data = await check.json().catch(() => ({}));
    if (!check.ok) {
      const detail = String(data?.message || data?.help || "").replace(/\\s+/g, " ").trim().slice(0, 240);
      const requestId = check.headers.get("x-ik-requestId") || "";
      console.error("ImageKit upload permission test failed:", check.status, detail || "No provider message", requestId);
      if (check.status === 401) return res.status(502).json({ success:false, configured:true, message:"ImageKit رفض المفتاح (401): المفتاح الخاص غير صحيح أو ملغى. راجع IMAGEKIT_PRIVATE_KEY في Render." });
      if (check.status === 403) {
        const extra = detail ? " تفاصيل ImageKit: " + detail : "";
        return res.status(502).json({ success:false, configured:true, message:"ImageKit رفض عملية الرفع (403). الأسباب المحتملة: المفتاح المقيّد لا يملك Media management → Read and write، أو المفتاح منتهي/الحساب معطّل/سعة التخزين ممتلئة." + extra + (requestId ? " رقم الطلب: " + requestId : "") });
      }
      return res.status(502).json({ success:false, configured:true, message:"فشل اختبار الرفع من ImageKit (HTTP " + check.status + "). " + (detail || "أعد المحاولة لاحقاً.") });
    }
    testFileId = data?.fileId || null;
    if (!testFileId) {
      console.error("ImageKit test upload succeeded without fileId.");
      return res.status(502).json({ success:false, configured:true, message:"ImageKit قبل الرفع التجريبي لكنه لم يُرجع معرّف الملف لتنظيفه. تحقق من مجلد machroui/_system_checks." });
    }
    // Remove the tiny test image so the check does not leave junk in the customer's library.
    const cleanup = await fetch("https://api.imagekit.io/v1/files/" + encodeURIComponent(testFileId), {
      method:"DELETE",
      headers:{ Authorization:auth },
      signal:AbortSignal.timeout(10000)
    });
    if (!cleanup.ok) {
      const cleanupBody = await cleanup.json().catch(() => ({}));
      console.error("ImageKit test file cleanup failed:", cleanup.status, cleanupBody?.message || "");
      return res.json({ success:true, configured:true, cleanupWarning:true, message:"نجح اختبار رفع صورة حقيقية إلى ImageKit. لكن تعذر حذف صورة الاختبار تلقائياً؛ احذف الملف machroui-upload-check من مجلد machroui/_system_checks." });
    }
    return res.json({ success:true, configured:true, message:"ممتاز! نجح رفع صورة اختبار حقيقية إلى ImageKit ثم حذفها. صلاحية الرفع تعمل." });
  } catch (error) {
    console.error("ImageKit upload permission test error:", error.message);
    return res.status(502).json({ success:false, configured:true, message:error.name === "TimeoutError" ? "انتهت مهلة اختبار الرفع إلى ImageKit. أعد المحاولة." : "تعذر الاتصال بخدمة ImageKit: " + String(error.message || "خطأ غير معروف").slice(0,160) });
  }
});

router.post("/media/upload", (req, res) => {
  imageUpload.single("file")(req, res, async (uploadError) => {
    if (uploadError) {
      const message = uploadError.code === "LIMIT_FILE_SIZE"
        ? "حجم الصورة يتجاوز 10 ميغابايت."
        : (uploadError.message || "تعذر استقبال الصورة.");
      return res.status(400).json({ success:false, message });
    }
    try {
      const purpose = req.body?.purpose;
      if (!["product", "logo", "cover"].includes(purpose)) {
        return res.status(400).json({ success:false, message:"نوع الصورة غير صحيح." });
      }
      if (!req.file || !hasValidImageHeader(req.file)) {
        return res.status(400).json({ success:false, message:"ملف الصورة غير صالح أو نوعه لا يطابق محتواه." });
      }

      const privateKey = String(process.env.IMAGEKIT_PRIVATE_KEY || "").trim();
      if (!privateKey) {
        return res.status(503).json({ success:false, message:"خدمة رفع الصور غير مهيأة في الخادم. أضف IMAGEKIT_PRIVATE_KEY إلى إعدادات Render." });
      }

      const folder = "machroui/" + req.user.id + "/" + (purpose === "product" ? "products" : "store");
      const extension = req.file.mimetype === "image/jpeg" ? "jpg" : (req.file.mimetype === "image/png" ? "png" : "webp");
      const fileName = purpose + "-" + Date.now() + "-" + require("crypto").randomUUID() + "." + extension;
      const form = new FormData();
      form.append("file", new Blob([req.file.buffer], { type:req.file.mimetype }), fileName);
      form.append("fileName", fileName);
      form.append("folder", folder);
      form.append("useUniqueFileName", "true");

      const uploadResponse = await fetch("https://upload.imagekit.io/api/v1/files/upload", {
        method:"POST",
        headers:{ Authorization:"Basic " + Buffer.from(privateKey + ":").toString("base64") },
        body:form,
        signal:AbortSignal.timeout(45000)
      });
      const uploaded = await uploadResponse.json().catch(() => ({}));
      if (!uploadResponse.ok) {
        const providerMessage = String(uploaded?.message || uploaded?.help || "").replace(/\\s+/g, " ").trim().slice(0, 220);
        console.error("ImageKit upload failed:", uploadResponse.status, providerMessage || "No provider message");
        let message = providerMessage || "لم تقبل خدمة ImageKit الصورة.";
        if (uploadResponse.status === 401) message = "مفتاح ImageKit الخاص غير صحيح أو ملغى. افحص IMAGEKIT_PRIVATE_KEY في Render.";
        else if (uploadResponse.status === 403) message = "رفض ImageKit رفع الصورة (403). تحقق من صلاحية Media management → Read and write للمفتاح المقيّد، ومن حالة الحساب وحد التخزين. " + (providerMessage || "لا توجد تفاصيل إضافية من الخدمة.");
        else if (uploadResponse.status === 429) message = "تم تجاوز حد طلبات ImageKit. انتظر قليلاً ثم أعد المحاولة.";
        else if (uploadResponse.status >= 500) message = "خدمة ImageKit تواجه عطلاً مؤقتاً. أعد المحاولة لاحقاً.";
        return res.status(502).json({ success:false, message:"فشل الرفع (ImageKit " + uploadResponse.status + "): " + message });
      }
      if (!uploaded?.url) {
        console.error("ImageKit upload response did not include a URL.");
        return res.status(502).json({ success:false, message:"لم تُرجع خدمة ImageKit رابطاً صالحاً." });
      }
      return res.json({ success:true, url:uploaded.url });
    } catch (error) {
      console.error("ImageKit server upload failed:", error.message);
      return res.status(502).json({ success:false, message:error.name === "TimeoutError" ? "انتهت مهلة رفع الصورة. جرّب صورة أصغر أو اتصالاً أقوى." : "تعذر الاتصال بخدمة ImageKit: " + String(error.message || "خطأ غير معروف").slice(0,160) });
    }
  });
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
