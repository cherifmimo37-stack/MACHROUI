"use strict";
let adminApp = null;
function getMessaging() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) return null;
  try {
    const admin = require("firebase-admin");
    if (!adminApp) {
      const serviceAccount = JSON.parse(raw);
      adminApp = admin.apps.length ? admin.app() : admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
    }
    return admin.messaging(adminApp);
  } catch (error) {
    console.error("Firebase Admin initialization failed:", error.message);
    return null;
  }
}
async function sendFcmToUser(pool, userId, payload) {
  const messaging = getMessaging();
  if (!messaging || !pool || !userId) return {sent:0, skipped:true};
  const result = await pool.query("SELECT id,token FROM fcm_devices WHERE user_id=$1", [userId]);
  let sent=0;
  for (const device of result.rows) {
    try {
      await messaging.send({token:device.token,data:{
        title:String(payload.title || "مشروعي").slice(0,80),
        body:String(payload.body || "لديك تحديث جديد").slice(0,220),
        url:String(payload.url || "/login.html").startsWith("/") && !String(payload.url || "").startsWith("//") ? String(payload.url || "/login.html") : "/login.html"
      },android:{priority:"high",notification:{channelId:"machroui_orders_v1",sound:"default",defaultVibrateTimings:true}}});
      sent++;
    } catch(error) {
      if (error.code==="messaging/registration-token-not-registered" || error.code==="messaging/invalid-registration-token") await pool.query("DELETE FROM fcm_devices WHERE id=$1",[device.id]).catch(()=>{});
      else console.error("FCM delivery failed:",error.code || error.message);
    }
  }
  return {sent,skipped:false};
}
module.exports={sendFcmToUser};
