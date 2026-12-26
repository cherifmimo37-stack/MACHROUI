(function(){
"use strict";
let lastToken="";
window.onMachrouiFcmToken=async function(token){
  if(typeof token!=="string"||!token||token.length>4096||token===lastToken)return;
  lastToken=token;
  try{
    const response=await fetch("/api/notifications/fcm/register",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({token})});
    const data=await response.json().catch(()=>({}));
    if(!response.ok){lastToken="";console.info("MACHROUI Android notification token will retry after login:",data.message||response.status);return;}
    window.dispatchEvent(new CustomEvent("machroui:fcm-ready",{detail:{message:data.message}}));
  }catch(error){lastToken="";console.warn("MACHROUI FCM registration deferred:",error.message);}
};
function requestToken(){
  if(window.MachrouiAndroid&&typeof window.MachrouiAndroid.requestNotificationPermission==="function"){
    window.MachrouiAndroid.requestNotificationPermission();
  }
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",requestToken);else requestToken();
})();
