"use strict";
const express = require("express");
const { requireAuth } = require("../middleware/auth");
const router = express.Router();

router.use((req, res, next) => requireAuth(req.app.locals.pool)(req, res, next));

router.post("/fcm/register", async (req, res) => {
  const token = typeof req.body?.token === "string" ? req.body.token.trim() : "";
  if (!token || token.length > 4096 || /\\s/.test(token)) return res.status(400).json({success:false,message:"رمز الجهاز غير صالح"});
  try {
    await req.app.locals.categorySeed;
    await req.app.locals.pool.query("INSERT INTO fcm_devices(user_id,token,created_at,updated_at) VALUES($1,$2,NOW(),NOW()) ON CONFLICT(token) DO UPDATE SET user_id=EXCLUDED.user_id,updated_at=NOW()",[req.user.id,token]);
    return res.status(201).json({success:true,message:"تم ربط إشعارات Android بحسابك"});
  } catch(error) {
    console.error("FCM token registration failed:",error.message);
    return res.status(500).json({success:false,message:"تعذر ربط إشعارات Android"});
  }
});

router.delete("/fcm/register", async (req,res) => {
  const token=typeof req.body?.token==="string"?req.body.token.trim():"";
  if(!token||token.length>4096)return res.status(400).json({success:false,message:"رمز الجهاز غير صالح"});
  try { await req.app.locals.pool.query("DELETE FROM fcm_devices WHERE user_id=$1 AND token=$2",[req.user.id,token]); return res.json({success:true}); }
  catch(error){ console.error("FCM token removal failed:",error.message); return res.status(500).json({success:false,message:"تعذر إلغاء ربط الجهاز"}); }
});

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
      "SELECT id,created_at,sound_enabled,vibration_enabled FROM push_subscriptions WHERE user_id=$1 ORDER BY created_at DESC LIMIT 1",
      [req.user.id]
    );
    return res.json({ success:true, enabled:result.rows.length>0, soundEnabled:result.rows[0]?.sound_enabled ?? true, vibrationEnabled:result.rows[0]?.vibration_enabled ?? true, configured:Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) });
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

router.patch("/push/preferences", async (req, res) => {
  const soundEnabled = req.body?.soundEnabled !== false;
  const vibrationEnabled = req.body?.vibrationEnabled !== false;
  try {
    await req.app.locals.categorySeed;
    const result = await req.app.locals.pool.query("UPDATE push_subscriptions SET sound_enabled=$1,vibration_enabled=$2,updated_at=NOW() WHERE user_id=$3 RETURNING id", [soundEnabled,vibrationEnabled,req.user.id]);
    if (!result.rows.length) return res.status(404).json({ success:false, message:"فعّل إشعارات هذا الجهاز أولاً" });
    return res.json({ success:true, soundEnabled, vibrationEnabled });
  } catch (error) {
    console.error("Push preferences update failed:", error.message);
    return res.status(500).json({ success:false, message:"تعذر حفظ تفضيلات الإشعارات" });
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
