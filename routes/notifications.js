"use strict";
const express = require("express");
const { requireAuth } = require("../middleware/auth");
const router = express.Router();

router.use((req, res, next) => requireAuth(req.app.locals.pool)(req, res, next));

router.get("/push/public-key", (req, res) => {
  const key = process.env.VAPID_PUBLIC_KEY;
  if (!key || !process.env.VAPID_PRIVATE_KEY) {
    return res.status(503).json({ success:false, message:"خدمة الإشعارات غير مهيأة على الخادم بعد" });
  }
  return res.json({ success:true, publicKey:key });
});

router.get("/push/status", async (req, res) => {
  try {
    await req.app.locals.categorySeed;
    const result = await req.app.locals.pool.query(
      "SELECT id,created_at FROM push_subscriptions WHERE user_id=$1 ORDER BY created_at DESC LIMIT 1",
      [req.user.id]
    );
    return res.json({ success:true, enabled:result.rows.length>0, configured:Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) });
  } catch (error) {
    console.error("Push status error:", error.message);
    return res.status(500).json({ success:false, message:"تعذر فحص إعدادات الإشعارات" });
  }
});

router.post("/push/subscribe", async (req, res) => {
  const subscription = req.body?.subscription;
  const endpoint = typeof subscription?.endpoint === "string" ? subscription.endpoint : "";
  const p256dh = subscription?.keys?.p256dh;
  const auth = subscription?.keys?.auth;
  if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY) {
    return res.status(503).json({ success:false, message:"خدمة الإشعارات غير مهيأة على الخادم بعد" });
  }
  try {
    const parsed = new URL(endpoint);
    if (parsed.protocol !== "https:" || endpoint.length > 2048 ||
        typeof p256dh !== "string" || p256dh.length > 256 ||
        typeof auth !== "string" || auth.length > 256) {
      return res.status(400).json({ success:false, message:"بيانات اشتراك الإشعارات غير صالحة" });
    }
    await req.app.locals.categorySeed;
    await req.app.locals.pool.query(
      "INSERT INTO push_subscriptions(user_id,endpoint,p256dh,auth,created_at,updated_at) VALUES($1,$2,$3,$4,NOW(),NOW()) ON CONFLICT(endpoint) DO UPDATE SET user_id=EXCLUDED.user_id,p256dh=EXCLUDED.p256dh,auth=EXCLUDED.auth,updated_at=NOW()",
      [req.user.id, endpoint, p256dh, auth]
    );
    return res.status(201).json({ success:true, message:"تم تفعيل إشعارات هذا الجهاز" });
  } catch (error) {
    console.error("Push subscription save failed:", error.message);
    return res.status(500).json({ success:false, message:"تعذر حفظ اشتراك الإشعارات" });
  }
});

router.delete("/push/subscribe", async (req, res) => {
  const endpoint = req.body?.endpoint;
  if (typeof endpoint !== "string" || endpoint.length > 2048) {
    return res.status(400).json({ success:false, message:"عنوان الاشتراك غير صالح" });
  }
  try {
    await req.app.locals.pool.query("DELETE FROM push_subscriptions WHERE user_id=$1 AND endpoint=$2", [req.user.id, endpoint]);
    return res.json({ success:true, message:"تم إيقاف إشعارات هذا الجهاز" });
  } catch (error) {
    console.error("Push subscription removal failed:", error.message);
    return res.status(500).json({ success:false, message:"تعذر إيقاف الإشعارات" });
  }
});

module.exports = router;
