(()=>{"use strict";
if(window.MACHROUI)return;
const style=document.createElement("style");
style.textContent=`
.mch-toast-stack{position:fixed;z-index:10020;left:18px;bottom:18px;display:grid;gap:9px;width:min(390px,calc(100vw - 36px));pointer-events:none}
.mch-toast{display:flex;align-items:flex-start;gap:11px;padding:14px 15px;border:1px solid #dce7f3;border-radius:15px;background:#fff;color:#173451;box-shadow:0 16px 42px #102d5026;font:700 13px/1.8 Cairo,Tahoma,Arial,sans-serif;direction:rtl;opacity:0;transform:translateY(12px);transition:opacity .2s,transform .2s;pointer-events:auto}
.mch-toast.is-visible{opacity:1;transform:translateY(0)}.mch-toast-mark{width:27px;height:27px;flex:0 0 27px;border-radius:9px;display:grid;place-items:center;background:#eaf5ef;color:#16845b;font-size:16px}
.mch-toast.is-error .mch-toast-mark{background:#fff0f0;color:#b43f4a}.mch-toast.is-warning .mch-toast-mark{background:#fff7e6;color:#9a7028}
.mch-toast-copy{flex:1;min-width:0;overflow-wrap:anywhere}.mch-toast-close{border:0;background:transparent;color:#8191a4;font-size:18px;line-height:1;cursor:pointer;padding:0 2px}
.mch-dialog-backdrop{position:fixed;z-index:10030;inset:0;display:grid;place-items:center;padding:18px;background:#0b2039a6;backdrop-filter:blur(5px);animation:mchFade .16s ease}
.mch-dialog{width:min(430px,100%);padding:23px;border:1px solid #e0e8f2;border-radius:21px;background:#fff;box-shadow:0 28px 80px #071a303d;direction:rtl;text-align:right;font-family:Cairo,Tahoma,Arial,sans-serif;animation:mchRise .2s ease}
.mch-dialog-symbol{width:48px;height:48px;display:grid;place-items:center;margin-bottom:13px;border-radius:15px;background:#eaf3ff;color:#176fe5;font-size:23px}
.mch-dialog.is-danger .mch-dialog-symbol{background:#fff0f0;color:#b43f4a}
.mch-dialog h3{margin:0 0 7px;color:#102d50;font-size:18px;font-weight:900}.mch-dialog p{margin:0;color:#61758b;font-size:13px;line-height:1.9;white-space:pre-line}
.mch-dialog input{display:block;width:100%;margin-top:15px;padding:12px 13px;border:1px solid #dce5f1;border-radius:11px;background:#fff;color:#102d50;font:600 14px Cairo,Tahoma,Arial,sans-serif;outline:none}
.mch-dialog input:focus{border-color:#1877f2;box-shadow:0 0 0 3px #1877f21a}
.mch-dialog-actions{display:flex;gap:9px;margin-top:21px}.mch-dialog-actions button{flex:1;min-height:44px;border:1px solid #dce5f1;border-radius:11px;background:#f3f6fb;color:#31506e;font:800 13px Cairo,Tahoma,Arial,sans-serif;cursor:pointer}
.mch-dialog-actions .mch-primary{border-color:#1877f2;background:linear-gradient(120deg,#1877f2,#0866d5);color:#fff}
.mch-dialog.is-danger .mch-dialog-actions .mch-primary{border-color:#bd4b55;background:linear-gradient(120deg,#c6535d,#a8323d);color:#fff}
.mch-dialog-actions button:focus-visible,.mch-toast-close:focus-visible{outline:3px solid #e0a800;outline-offset:2px}
@keyframes mchFade{from{opacity:0}to{opacity:1}}@keyframes mchRise{from{opacity:0;transform:translateY(9px) scale(.985)}to{opacity:1;transform:none}}
@media(max-width:600px){.mch-toast-stack{left:12px;bottom:calc(12px + env(safe-area-inset-bottom));width:calc(100vw - 24px)}.mch-dialog{padding:19px;border-radius:18px}}
@media(prefers-reduced-motion:reduce){.mch-toast,.mch-dialog-backdrop,.mch-dialog{animation:none;transition:none}}
`;
document.head.appendChild(style);
let toastStack;
function notify(message,type){
 const text=String(message??"");
 const mode=type||(text.startsWith("تم")||text.includes("بنجاح")||text.includes("تمت")?"success":/اختر|يرجى|تنبيه|تأكد|هل تريد/.test(text)?"warning":"error");
 if(!toastStack){toastStack=document.createElement("div");toastStack.className="mch-toast-stack";toastStack.setAttribute("aria-live","polite");toastStack.setAttribute("aria-atomic","false");document.body.appendChild(toastStack);}
 const item=document.createElement("div");item.className="mch-toast"+(mode==="error"?" is-error":mode==="warning"?" is-warning":"");
 const mark=document.createElement("span");mark.className="mch-toast-mark";mark.textContent=mode==="error"?"!":mode==="warning"?"!":"✓";
 const copy=document.createElement("span");copy.className="mch-toast-copy";copy.textContent=text;
 const close=document.createElement("button");close.className="mch-toast-close";close.type="button";close.setAttribute("aria-label","إغلاق");close.textContent="×";close.onclick=()=>item.remove();
 item.append(mark,copy,close);toastStack.appendChild(item);requestAnimationFrame(()=>item.classList.add("is-visible"));
 const timer=setTimeout(()=>{item.classList.remove("is-visible");setTimeout(()=>item.remove(),220);},4200);
 close.addEventListener("click",()=>clearTimeout(timer),{once:true});
}
function dialog({title,message,yes="تأكيد",no="إلغاء",danger=false,inputValue=null,placeholder=""}){
 return new Promise(resolve=>{
  const backdrop=document.createElement("div");backdrop.className="mch-dialog-backdrop";
  const panel=document.createElement("section");panel.className="mch-dialog"+(danger?" is-danger":"");panel.setAttribute("role","dialog");panel.setAttribute("aria-modal","true");panel.setAttribute("aria-labelledby","mch-dialog-title");
  const symbol=document.createElement("div");symbol.className="mch-dialog-symbol";symbol.textContent=danger?"!":"؟";
  const heading=document.createElement("h3");heading.id="mch-dialog-title";heading.textContent=title;
  const body=document.createElement("p");body.textContent=message;panel.append(symbol,heading,body);
  let field=null;if(inputValue!==null){field=document.createElement("input");field.type="text";field.value=inputValue;field.placeholder=placeholder;field.setAttribute("aria-label",placeholder||"النص");panel.appendChild(field);}
  const actions=document.createElement("div");actions.className="mch-dialog-actions";
  const cancel=document.createElement("button");cancel.type="button";cancel.textContent=no;
  const accept=document.createElement("button");accept.type="button";accept.className="mch-primary";accept.textContent=yes;
  actions.append(cancel,accept);panel.appendChild(actions);backdrop.appendChild(panel);document.body.appendChild(backdrop);
  let done=false;const finish=value=>{if(done)return;done=true;document.removeEventListener("keydown",keyHandler);backdrop.remove();resolve(value);};
  cancel.onclick=()=>finish(inputValue!==null?null:false);accept.onclick=()=>finish(inputValue!==null?field.value:true);
  backdrop.addEventListener("click",e=>{if(e.target===backdrop)finish(inputValue!==null?null:false);});
  const keyHandler=e=>{if(e.key==="Escape"){e.preventDefault();finish(inputValue!==null?null:false);}else if(e.key==="Enter"&&document.activeElement!==cancel){e.preventDefault();finish(inputValue!==null?field.value:true);}};
  document.addEventListener("keydown",keyHandler);(field||accept).focus();
 });
}
window.MACHROUI=Object.freeze({
 notify,
 confirm(message){const text=String(message??"هل أنت متأكد من المتابعة؟");const danger=/حذف|إلغاء|الغاء|إغلاق|تعليق|نهائياً|نهائي|الخروج/.test(text);return dialog({title:danger?"تأكيد الإجراء":"يرجى تأكيد المتابعة",message:text,yes:danger?"نعم، متابعة":"تأكيد",no:"تراجع",danger});},
 prompt(message,defaultValue=""){return dialog({title:"إدخال النص",message:String(message??""),yes:"متابعة",no:"إلغاء",inputValue:String(defaultValue??""),placeholder:"أدخل النص المطلوب"});}
});
})();