(function(){
"use strict";
function currentPath(){return (location.pathname.split("/").pop()||"index.html").toLowerCase();}
async function isSeller(){
 try{const response=await fetch("/api/auth/me",{credentials:"same-origin"});const data=await response.json();return data.user?.role==="seller";}
 catch(_){return false;}
}
async function addBottomNavigation(){
 const path=currentPath();
 if(["dashboard.html","admin.html","customer.html"].includes(path)) return;
 if(document.querySelector(".machroui-bottom-nav")) return;
 // Customer shopping shortcuts must not appear in a seller session.
 if(await isSeller()) return;
 if(document.querySelector(".machroui-bottom-nav")) return;
 const links=[
  ["index.html",'<svg viewBox="0 0 24 24"><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/></svg>',"الرئيسية"],
  ["stores.html",'<svg viewBox="0 0 24 24"><path d="M3 10h18M5 10v10h14V10M4 4h16l2 6H2zM9 20v-6h6v6"/></svg>',"المتاجر"],
  ["cart.html",'<svg viewBox="0 0 24 24"><path d="M3 3h2l2.2 11.5a2 2 0 0 0 2 1.6h8.9a2 2 0 0 0 2-1.6L22 8H6"/><circle cx="10" cy="20" r="1"/><circle cx="18" cy="20" r="1"/></svg>',"السلة"],
  ["login.html",'<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>',"حسابي"]
 ];
 const nav=document.createElement("nav");
 nav.className="machroui-bottom-nav";
 nav.setAttribute("aria-label","التنقل الرئيسي");
 nav.innerHTML=links.map(([href,icon,label])=>'<a href="'+href+'"'+(path===href?' class="active" aria-current="page"':'')+'><span class="nav-icon" aria-hidden="true">'+icon+'</span><span>'+label+'</span></a>').join("");
 document.body.appendChild(nav);
}
function safeShareUrl(raw){
 try{return new URL(raw,location.href).href;}catch(_){return location.href;}
}
async function copyText(value){
 if(navigator.clipboard&&window.isSecureContext){await navigator.clipboard.writeText(value);return;}
 const area=document.createElement("textarea");area.value=value;area.setAttribute("readonly","");
 area.style.position="fixed";area.style.opacity="0";document.body.appendChild(area);area.select();
 const ok=document.execCommand("copy");area.remove();if(!ok)throw new Error("تعذر نسخ الرابط");
}
document.addEventListener("click",async function(event){
 const button=event.target.closest("[data-machroui-share]");
 if(!button)return;
 const url=safeShareUrl(button.dataset.url||location.href);
 const action=button.dataset.machrouiShare;
 try{
  if(action==="native"){
   const title=button.dataset.title||document.title;
   if(navigator.share){await navigator.share({title,text:title,url});}
   else{
    const share="https://www.facebook.com/sharer/sharer.php?u="+encodeURIComponent(url);
    if(/Android/i.test(navigator.userAgent)){location.href=share;}else{window.open(share,"_blank","noopener,noreferrer,width=640,height=520");}
   }
  }else if(action==="facebook"){
   const share="https://www.facebook.com/sharer/sharer.php?u="+encodeURIComponent(url);
   if(/Android/i.test(navigator.userAgent)){location.href=share;}else{window.open(share,"_blank","noopener,noreferrer,width=640,height=520");}
  }else{
   await copyText(url);
   const old=button.innerHTML;button.innerHTML='<span aria-hidden="true">✓</span> تم نسخ الرابط';
   setTimeout(()=>{button.innerHTML=old;},1600);
  }
 }catch(error){MACHROUI.notify(error.message||"تعذر تنفيذ المشاركة");}
});
document.addEventListener("DOMContentLoaded",()=>{addBottomNavigation();});
if(document.readyState!=="loading")addBottomNavigation();
})();