(function(){
"use strict";
function currentPath(){return (location.pathname.split("/").pop()||"index.html").toLowerCase();}
function addBottomNavigation(){
 const path=currentPath();
 if(["dashboard.html","admin.html","customer.html"].includes(path)) return;
 if(document.querySelector(".machroui-bottom-nav")) return;
 const links=[
  ["index.html","⌂","الرئيسية"],
  ["stores.html","▦","المتاجر"],
  ["cart.html","🛒","السلة"],
  ["login.html","♙","حسابي"]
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
 const title=button.dataset.title||document.title;
 const action=button.dataset.machrouiShare;
 try{
  if(action==="facebook"){
   const share="https://www.facebook.com/sharer/sharer.php?u="+encodeURIComponent(url);
   if(/Android/i.test(navigator.userAgent)){location.href=share;}else{window.open(share,"_blank","noopener,noreferrer,width=640,height=520");}
  }else{
   await copyText(url);
   const old=button.textContent;button.textContent="✓ تم نسخ الرابط";
   setTimeout(()=>{button.textContent=old;},1600);
  }
 }catch(error){alert(error.message||"تعذر تنفيذ المشاركة");}
});
document.addEventListener("DOMContentLoaded",addBottomNavigation);
if(document.readyState!=="loading")addBottomNavigation();
})();