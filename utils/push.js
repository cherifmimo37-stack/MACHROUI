"use strict";
const webpush = require("web-push");

let configured = false;
function configure() {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return false;
  if (!configured) {
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || "https://machroui.onrender.com", publicKey, privateKey);
    configured = true;
  }
  return true;
}

async function sendPushToUser(pool, userId, payload) {
  if (!pool || !userId || !configure()) return { sent: 0, skipped: true };
  const result = await pool.query(
    "SELECT id,endpoint,p256dh,auth,sound_enabled,vibration_enabled FROM push_subscriptions WHERE user_id=$1",
    [userId]
  );
  let sent = 0;
  for (const subscription of result.rows) {
    try {
      await webpush.sendNotification(
        { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
        JSON.stringify({ ...payload, soundEnabled: subscription.sound_enabled, vibrationEnabled: subscription.vibration_enabled }),
        { TTL: 60 * 60, urgency: "high" }
      );
      sent++;
    } catch (error) {
      if (error.statusCode === 404 || error.statusCode === 410) {
        await pool.query("DELETE FROM push_subscriptions WHERE id=$1", [subscription.id]).catch(() => {});
      } else {
        console.error("Web Push delivery failed:", error.statusCode || error.message);
      }
    }
  }
  return { sent, skipped: false };
}

module.exports = { sendPushToUser };
