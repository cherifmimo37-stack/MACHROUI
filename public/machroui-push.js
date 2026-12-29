(function () {
  "use strict";
  // The Android APK uses Android's system notification permission and settings.
  // Web Push APIs are not reliably available inside Android WebView; do not show
  // a fake in-page permission panel there. Browser users retain the existing Web Push flow.
  if (window.MachrouiAndroid && window.MachrouiAndroid.isNativeApp && window.MachrouiAndroid.isNativeApp()) {
    window.MACHROUI_NATIVE_NOTIFICATIONS = {
      openSettings: function () { window.MachrouiAndroid.openNotificationSettings(); },
      requestPermission: function () { window.MachrouiAndroid.requestNotificationPermission(); }
    };
    return;
  }

  function base64ToBytes(value) {
    const padding = "=".repeat((4 - value.length % 4) % 4);
    const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
    const raw = atob(base64);
    return Uint8Array.from(raw, char => char.charCodeAt(0));
  }
  function addStyles() {
    if (document.getElementById("machroui-push-style")) return;
    const style = document.createElement("style");
    style.id = "machroui-push-style";
    style.textContent = ".machroui-push-panel{position:fixed;z-index:9998;bottom:88px;inset-inline-start:16px;width:min(330px,calc(100vw - 32px));padding:14px;border:1px solid #d9c8ee;border-radius:18px;background:linear-gradient(145deg,#fff,#f8f3ff);box-shadow:0 14px 38px #25133a26;color:#28183a;font:inherit}.machroui-push-panel strong{display:block;margin-bottom:5px;color:#40205d}.machroui-push-panel p{font-size:12px;line-height:1.7;margin:0 0 10px;color:#665875}.machroui-push-panel button{width:100%;min-height:42px;border:0;border-radius:12px;background:linear-gradient(110deg,#5b347e,#35204c);color:white;font:inherit;font-weight:800;cursor:pointer}.machroui-push-panel button:disabled{opacity:.6}.machroui-push-status{font-size:11px;margin-top:8px;color:#6b5a7b;line-height:1.6}.machroui-push-pref{display:flex;align-items:center;gap:8px;margin:8px 0;font-size:12px}.machroui-push-pref input{accent-color:#5b347e}.machroui-push-panel .machroui-push-close{position:absolute;top:7px;inset-inline-end:9px;width:27px;min-height:27px;background:transparent;color:#6d5b7c;font-size:18px}";
    document.head.appendChild(style);
  }
  async function installPush() {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) throw new Error("هذا المتصفح لا يدعم إشعارات الخلفية. جرّب Chrome على Android.");
    if (!window.isSecureContext) throw new Error("يجب فتح المنصة عبر اتصال HTTPS.");
    const permission = await Notification.requestPermission();
    if (permission !== "granted") throw new Error("لم يتم السماح بالإشعارات من إعدادات المتصفح.");
    const keyResponse = await fetch("/api/notifications/push/public-key", { credentials:"same-origin" });
    const keyData = await keyResponse.json().catch(() => ({}));
    if (!keyResponse.ok || !keyData.publicKey) throw new Error(keyData.message || "خدمة الإشعارات غير مهيأة.");
    const registration = await navigator.serviceWorker.register("/service-worker.js", { scope:"/" });
    await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) subscription = await registration.pushManager.subscribe({ userVisibleOnly:true, applicationServerKey:base64ToBytes(keyData.publicKey) });
    const saved = await fetch("/api/notifications/push/subscribe", { method:"POST", credentials:"same-origin", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ subscription:subscription.toJSON() }) });
    const savedData = await saved.json().catch(() => ({}));
    if (!saved.ok) throw new Error(savedData.message || "تعذر حفظ الاشتراك.");
    return "تم تفعيل الإشعارات على هذا الجهاز.";
  }
  function addPanel() {
    const page = (location.pathname.split("/").pop() || "").toLowerCase();
    if (!["dashboard.html","customer.html"].includes(page) || document.querySelector(".machroui-push-panel")) return;
    addStyles();
    const panel = document.createElement("section");
    panel.className = "machroui-push-panel";
    panel.setAttribute("aria-label","إعدادات إشعارات الهاتف");
    panel.innerHTML = '<button type="button" class="machroui-push-close" aria-label="إغلاق">×</button><strong>إشعارات الهاتف</strong><p>استقبل تنبيهات الطلبات وتحديثاتها حتى عندما تكون الصفحة مغلقة.</p><label class="machroui-push-pref"><input type="checkbox" class="machroui-push-sound" checked> صوت إشعار الهاتف</label><label class="machroui-push-pref"><input type="checkbox" class="machroui-push-vibration" checked> اهتزاز عند وصول الإشعار</label><button type="button" class="machroui-push-enable">تفعيل إشعارات هذا الجهاز</button><button type="button" class="machroui-push-save" style="margin-top:7px;background:linear-gradient(110deg,#b88718,#8c6410)">حفظ تفضيلات التنبيه</button><div class="machroui-push-status" role="status" aria-live="polite">لم يتم التحقق من حالة الاشتراك بعد.</div>';
    document.body.appendChild(panel);
    const status = panel.querySelector(".machroui-push-status");
    panel.querySelector(".machroui-push-close").addEventListener("click", () => panel.remove());
    panel.querySelector(".machroui-push-enable").addEventListener("click", async event => {
      const button = event.currentTarget; button.disabled = true; status.textContent = "جارٍ تفعيل الإشعارات...";
      try { status.textContent = await installPush(); button.textContent = "الإشعارات مفعّلة"; }
      catch (error) { status.textContent = error.message || "تعذر تفعيل الإشعارات."; }
      finally { button.disabled = false; }
    });
    panel.querySelector(".machroui-push-save").addEventListener("click",async event=>{
      const button=event.currentTarget;button.disabled=true;
      try{const response=await fetch("/api/notifications/push/preferences",{method:"PATCH",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({soundEnabled:panel.querySelector(".machroui-push-sound").checked,vibrationEnabled:panel.querySelector(".machroui-push-vibration").checked})});const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.message||"تعذر حفظ التفضيلات");status.textContent="تم حفظ إعدادات الصوت والاهتزاز لهذا الجهاز.";}catch(error){status.textContent=error.message;}finally{button.disabled=false;}
    });
    fetch("/api/notifications/push/status",{credentials:"same-origin"}).then(r=>r.json()).then(data=>{
      if(data.success&&data.enabled){status.textContent="هذا الجهاز مسجل لاستقبال الإشعارات.";panel.querySelector(".machroui-push-enable").textContent="تحديث اشتراك الإشعارات";panel.querySelector(".machroui-push-sound").checked=data.soundEnabled!==false;panel.querySelector(".machroui-push-vibration").checked=data.vibrationEnabled!==false;}
      else if(data.success&&!data.configured)status.textContent="الخادم يحتاج إعداد مفاتيح الإشعارات قبل التفعيل.";
    }).catch(()=>{});
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",addPanel);else addPanel();
})();
