const express = require("express");
const crypto = require("crypto");
const { requireAuth, requireRole } = require("../middleware/auth");
const { hashSessionToken } = require("../utils/security");
const { normalizePhone, cleanText } = require("../utils/validation");
const { sendPushToUser } = require("../utils/push");
const { sendFcmToUser } = require("../utils/fcm");

const router = express.Router();
const labels = {
  new: "طلب جديد", awaiting_confirmation: "في انتظار التأكيد",
  accepted: "تم قبول الطلب", preparing: "قيد التحضير",
  ready: "جاهز للتسليم", completed: "مكتمل", cancelled: "ملغى"
};

function cookieToken(req) {
  for (const part of String(req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i < 0 || part.slice(0, i).trim() !== "machroui_session") continue;
    try { return decodeURIComponent(part.slice(i + 1).trim()); } catch { return null; }
  }
  return null;
}
async function optionalCustomer(pool, req) {
  const token = cookieToken(req);
  if (!token) return null;
  const r = await pool.query(
    "SELECT u.id, u.role FROM user_sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>NOW() AND u.account_status='active' LIMIT 1",
    [hashSessionToken(token)]
  );
  return r.rows[0]?.role === "customer" ? r.rows[0] : null;
}
function validUuid(v) {
  return typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
}
function orderNumber() {
  return "MCH-" + new Date().toISOString().slice(0, 10).replace(/-/g, "") + "-" + crypto.randomInt(100000, 1000000);
}

// إنشاء طلب حقيقي: السعر والمخزون يؤخذان حصراً من قاعدة البيانات
router.post("/", async (req, res) => {
  const pool = req.app.locals.pool;
  if (!pool) return res.status(503).json({success:false,message:"الخدمة غير متاحة حالياً"});

  const name=cleanText(req.body?.customer_name,80);
  const phone=normalizePhone(req.body?.customer_phone);
  const wilaya=cleanText(req.body?.wilaya,50);
  const commune=cleanText(req.body?.commune,70);
  const deliveryMethod=req.body?.delivery_method??"direct";
  if(!["direct","pickup"].includes(deliveryMethod)) return res.status(400).json({success:false,message:"طريقة الاستلام غير صحيحة"});
  const submittedAddress=cleanText(req.body?.delivery_address,180);
  const address=deliveryMethod==="pickup"?(submittedAddress||"استلام من المتجر"):submittedAddress;
  const notes=cleanText(req.body?.customer_notes,500);
  const rawItems=Array.isArray(req.body?.items)?req.body.items:[{product_id:req.body?.product_id,quantity:req.body?.quantity}];

  if(name.length<3||!phone||!wilaya||commune.length<2||(deliveryMethod==="direct"&&address.length<5)||rawItems.length<1||rawItems.length>30){
    return res.status(400).json({success:false,message:"تحقق من بيانات الزبون والعنوان وأضف منتجات صالحة للسلة"});
  }

  const combined=new Map();
  for(const item of rawItems){
    const id=item?.product_id;
    const quantity=Number(item?.quantity);
    if(!validUuid(id)||!Number.isInteger(quantity)||quantity<1||quantity>99){
      return res.status(400).json({success:false,message:"توجد بيانات منتج أو كمية غير صحيحة"});
    }
    const total=(combined.get(id)||0)+quantity;
    if(total>99)return res.status(400).json({success:false,message:"الحد الأقصى لكل منتج هو 99 قطعة"});
    combined.set(id,total);
  }

  let client;
  try{
    const customer=await optionalCustomer(pool,req);
    client=await pool.connect();
    await client.query("BEGIN");
    const ids=Array.from(combined.keys());
    const result=await client.query(
      "SELECT p.id,p.name,p.price,p.stock_quantity,s.id AS store_id,s.name AS store_name,s.owner_user_id,s.delivery_fee,s.delivery_enabled,s.pickup_enabled,(SELECT pi.image_url FROM product_images pi WHERE pi.product_id=p.id ORDER BY pi.display_order LIMIT 1) AS image_url FROM products p JOIN stores s ON s.id=p.store_id WHERE p.id=ANY($1::uuid[]) AND p.product_status='active' AND s.store_status='active' FOR UPDATE OF p,s",
      [ids]
    );
    if(result.rows.length!==ids.length){
      await client.query("ROLLBACK");
      return res.status(409).json({success:false,message:"أحد المنتجات في السلة لم يعد متاحاً. حدّث السلة وحاول مجدداً"});
    }
    const storeIds=new Set(result.rows.map(p=>p.store_id));
    if(storeIds.size!==1){
      await client.query("ROLLBACK");
      return res.status(400).json({success:false,message:"السلة يجب أن تحتوي منتجات متجر واحد فقط. أتمم طلب كل متجر على حدة"});
    }
    const store=result.rows[0];
    if(deliveryMethod==="direct"&&!store.delivery_enabled){await client.query("ROLLBACK");return res.status(400).json({success:false,message:"التوصيل غير متاح في هذا المتجر"});}
    if(deliveryMethod==="pickup"&&!store.pickup_enabled){await client.query("ROLLBACK");return res.status(400).json({success:false,message:"الاستلام من المتجر غير متاح"});}
    const deliveryFee=deliveryMethod==="direct"?Number(store.delivery_fee||0):0;
    const items=[];
    let subtotal=0;
    for(const p of result.rows){
      const quantity=combined.get(p.id);
      if(p.stock_quantity!==null&&Number(p.stock_quantity)<quantity){
        await client.query("ROLLBACK");
        return res.status(409).json({success:false,message:"الكمية غير كافية للمنتج: "+p.name});
      }
      const unitPrice=Number(p.price);
      const lineTotal=Math.round(unitPrice*quantity*100)/100;
      subtotal+=lineTotal;
      items.push({product_id:p.id,product_name:p.name,product_image_url:p.image_url,unit_price:unitPrice,quantity,line_total:lineTotal});
    }
    subtotal=Math.round(subtotal*100)/100;
    const number=orderNumber();
    const tracking=crypto.randomBytes(24).toString("hex");
    const totalAmount=Math.round((subtotal+deliveryFee)*100)/100;
    const inserted=await client.query(
      "INSERT INTO orders(order_number,tracking_code,store_id,customer_user_id,customer_name,customer_phone,wilaya,commune,delivery_address,customer_notes,status,subtotal,delivery_fee,total_amount,delivery_method) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'new',$11,$12,$13,$14) RETURNING id,order_number,status,subtotal,delivery_fee,total_amount,created_at",
      [number,tracking,store.store_id,customer?.id||null,name,phone,wilaya,commune,address,notes,subtotal,deliveryFee,totalAmount,deliveryMethod]
    );
    const order=inserted.rows[0];
    for(const item of items){
      await client.query(
        "INSERT INTO order_items(order_id,product_id,product_name,product_image_url,unit_price,quantity,line_total) VALUES($1,$2,$3,$4,$5,$6,$7)",
        [order.id,item.product_id,item.product_name,item.product_image_url,item.unit_price,item.quantity,item.line_total]
      );
    }
    await client.query(
      "INSERT INTO order_status_history(order_id,old_status,new_status,changed_by,note) VALUES($1,NULL,'new',$2,'تم إنشاء الطلب')",
      [order.id,customer?.id||null]
    );
    await client.query(
      "INSERT INTO notifications(user_id,title,message,notification_type,related_order_id) VALUES($1,'طلب جديد',$2,'new_order',$3)",
      [store.owner_user_id,"استقبل متجرك طلباً جديداً رقم "+number+" يتضمن "+items.length+" منتجاً",order.id]
    );
    await client.query("COMMIT");
    void sendPushToUser(pool, store.owner_user_id, { title:"طلب جديد في متجرك", body:"استقبلت طلباً جديداً رقم "+number, url:"/dashboard.html#orders", tag:"new-order-"+order.id }).catch(error=>console.error("New-order push error:",error.message));
    void sendFcmToUser(pool, store.owner_user_id, { title:"طلب جديد في متجرك", body:"استقبلت طلباً جديداً رقم "+number, url:"/dashboard.html#orders" }).catch(error=>console.error("New-order FCM error:",error.message));
    return res.status(201).json({success:true,message:"تم إرسال طلبك إلى صاحب المشروع بنجاح",order:{
      id:order.id,order_number:order.order_number,tracking_code:tracking,status:order.status,status_label:labels[order.status],
      subtotal:order.subtotal,delivery_fee:order.delivery_fee,total_amount:order.total_amount,delivery_method:deliveryMethod,store_name:store.store_name,items,created_at:order.created_at
    }});
  }catch(error){
    if(client){try{await client.query("ROLLBACK");}catch{}}
    console.error("Create order error:",error.message);
    return res.status(500).json({success:false,message:"تعذر إرسال الطلب حالياً، يرجى المحاولة لاحقاً"});
  }finally{if(client)client.release();}
});

// التتبع يتطلب رقم الطلب ورقم الهاتف المسجل به
router.get("/track/:orderNumber", async (req, res) => {
  const pool = req.app.locals.pool;
  if (!pool) return res.status(503).json({ success: false, message: "الخدمة غير متاحة حالياً" });
  const number = cleanText(req.params.orderNumber, 40).toUpperCase();
  const phone = normalizePhone(req.query.phone);
  if (!number || !phone) return res.status(400).json({ success: false, message: "أدخل رقم الطلب ورقم الهاتف" });

  try {
    const r = await pool.query(
      "SELECT o.id,o.order_number,o.status,o.created_at,o.updated_at,o.customer_name,s.name AS store_name,COALESCE(json_agg(json_build_object('product_name',oi.product_name,'quantity',oi.quantity,'unit_price',oi.unit_price,'line_total',oi.line_total)) FILTER (WHERE oi.id IS NOT NULL),'[]'::json) AS items FROM orders o JOIN stores s ON s.id=o.store_id LEFT JOIN order_items oi ON oi.order_id=o.id WHERE o.order_number=$1 AND o.customer_phone=$2 GROUP BY o.id,s.name LIMIT 1",
      [number, phone]
    );
    if (!r.rows.length) return res.status(404).json({ success: false, message: "لم نجد طلباً يطابق رقم الطلب ورقم الهاتف" });
    const history = await pool.query(
      "SELECT old_status,new_status,note,created_at FROM order_status_history WHERE order_id=$1 ORDER BY created_at ASC",
      [r.rows[0].id]
    );
    return res.json({ success: true, order: { ...r.rows[0], status_label: labels[r.rows[0].status], history: history.rows } });
  } catch (error) {
    console.error("Track order error:", error.message);
    return res.status(500).json({ success: false, message: "تعذر متابعة الطلب حالياً" });
  }
});

// ما يلي خاص بلوحة التاجر
router.use((req, res, next) => requireAuth(req.app.locals.pool)(req, res, next));
router.use(requireRole("seller"));

router.get("/seller/list", async (req, res) => {
  try {
    const r = await req.app.locals.pool.query(
      "SELECT o.id,o.order_number,o.customer_name,o.customer_phone,o.wilaya,o.commune,o.delivery_address,o.customer_notes,o.status,o.subtotal,o.delivery_fee,o.delivery_method,o.total_amount,o.created_at,COALESCE(json_agg(json_build_object('product_id',oi.product_id,'product_name',oi.product_name,'quantity',oi.quantity,'unit_price',oi.unit_price,'line_total',oi.line_total)) FILTER (WHERE oi.id IS NOT NULL),'[]'::json) AS items FROM orders o JOIN stores s ON s.id=o.store_id LEFT JOIN order_items oi ON oi.order_id=o.id WHERE s.owner_user_id=$1 GROUP BY o.id ORDER BY o.created_at DESC LIMIT 100",
      [req.user.id]
    );
    const unread = await req.app.locals.pool.query(
      "SELECT COUNT(*)::int AS count FROM notifications n JOIN orders o ON o.id=n.related_order_id JOIN stores s ON s.id=o.store_id WHERE n.user_id=$1 AND s.owner_user_id=$1 AND n.notification_type='new_order' AND n.is_read=FALSE",
      [req.user.id]
    );
    return res.json({ success: true, orders: r.rows, unread_new_orders: unread.rows[0]?.count || 0 });
  } catch (error) {
    console.error("Seller orders error:", error.message);
    return res.status(500).json({ success: false, message: "تعذر تحميل الطلبات" });
  }
});

// اعتبار تنبيهات الطلبات الجديدة مشاهدة عند فتح قائمة الطلبات
router.post("/seller/seen", async (req, res) => {
  try {
    const result = await req.app.locals.pool.query(
      "UPDATE notifications n SET is_read=TRUE FROM orders o JOIN stores s ON s.id=o.store_id WHERE n.related_order_id=o.id AND n.user_id=$1 AND s.owner_user_id=$1 AND n.notification_type='new_order' AND n.is_read=FALSE RETURNING n.id",
      [req.user.id]
    );
    return res.json({ success:true, marked_as_read:result.rowCount });
  } catch (error) {
    console.error("Mark seller order alerts as seen error:", error.message);
    return res.status(500).json({ success:false, message:"تعذر تحديث تنبيهات الطلبات" });
  }
});

router.patch("/seller/:id/status", async (req, res) => {
  const pool = req.app.locals.pool;
  const id = req.params.id;
  const next = req.body?.status;
  const transitions = {
    new: ["awaiting_confirmation", "accepted", "cancelled"],
    awaiting_confirmation: ["accepted", "cancelled"],
    accepted: ["preparing", "cancelled"],
    preparing: ["ready", "cancelled"],
    ready: ["completed", "cancelled"],
    completed: [], cancelled: []
  };
  if (!validUuid(id) || !Object.prototype.hasOwnProperty.call(labels, next)) {
    return res.status(400).json({ success: false, message: "بيانات الحالة غير صحيحة" });
  }
  let client;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    const r = await client.query(
      "SELECT o.id,o.status,o.order_number,o.customer_user_id FROM orders o JOIN stores s ON s.id=o.store_id WHERE o.id=$1 AND s.owner_user_id=$2 FOR UPDATE OF o",
      [id, req.user.id]
    );
    if (!r.rows.length) {
      await client.query("ROLLBACK");
      return res.status(404).json({ success: false, message: "الطلب غير موجود في متجرك" });
    }
    const current = r.rows[0];
    if (!transitions[current.status]?.includes(next)) {
      await client.query("ROLLBACK");
      return res.status(409).json({ success: false, message: "لا يمكن تغيير حالة الطلب من هذه المرحلة" });
    }
    // خصم المخزون عند قبول الطلب، وإرجاعه إذا أُلغي بعد القبول
    if (next === "accepted" || (next === "cancelled" && ["accepted","preparing","ready"].includes(current.status))) {
      const items = await client.query("SELECT product_id,quantity FROM order_items WHERE order_id=$1", [id]);
      for (const item of items.rows) {
        if (!item.product_id) continue;
        const product = await client.query("SELECT stock_quantity FROM products WHERE id=$1 FOR UPDATE", [item.product_id]);
        if (!product.rows.length || product.rows[0].stock_quantity === null) continue;
        if (next === "accepted") {
          const changed = await client.query(
            "UPDATE products SET stock_quantity=stock_quantity-$1,updated_at=NOW() WHERE id=$2 AND stock_quantity >= $1 RETURNING id",
            [item.quantity,item.product_id]
          );
          if (!changed.rows.length) {
            await client.query("ROLLBACK");
            return res.status(409).json({ success:false, message:"المخزون الحالي لا يكفي لقبول هذا الطلب" });
          }
        } else {
          await client.query(
            "UPDATE products SET stock_quantity=stock_quantity+$1,updated_at=NOW() WHERE id=$2",
            [item.quantity,item.product_id]
          );
        }
      }
    }
    await client.query("UPDATE orders SET status=$1,updated_at=NOW() WHERE id=$2", [next, id]);
    await client.query(
      "INSERT INTO order_status_history (order_id,old_status,new_status,changed_by,note) VALUES ($1,$2,$3,$4,$5)",
      [id, current.status, next, req.user.id, labels[next]]
    );
    if (current.customer_user_id) {
      await client.query(
        "INSERT INTO notifications (user_id,title,message,notification_type,related_order_id) VALUES ($1,'تحديث طلبك',$2,'order_status',$3)",
        [current.customer_user_id, "تم تحديث حالة طلبك " + current.order_number + ": " + labels[next], id]
      );
    }
    await client.query("COMMIT");
    if (current.customer_user_id) { void sendPushToUser(pool, current.customer_user_id, { title:"تحديث طلبك", body:"تم تحديث حالة الطلب "+current.order_number+": "+labels[next], url:"/customer.html#orders", tag:"order-status-"+id }).catch(error=>console.error("Order-status push error:",error.message)); void sendFcmToUser(pool, current.customer_user_id, { title:"تحديث طلبك", body:"تم تحديث حالة الطلب "+current.order_number+": "+labels[next], url:"/customer.html#orders" }).catch(error=>console.error("Order-status FCM error:",error.message)); }
    return res.json({ success: true, message: "تم تحديث حالة الطلب", status: next, status_label: labels[next] });
  } catch (error) {
    if (client) { try { await client.query("ROLLBACK"); } catch {} }
    console.error("Update order status error:", error.message);
    return res.status(500).json({ success: false, message: "تعذر تحديث حالة الطلب" });
  } finally {
    if (client) client.release();
  }
});

router.delete("/seller/:id", async (req, res) => {
  const id = req.params.id;
  if (!validUuid(id)) return res.status(400).json({ success:false, message:"معرّف الطلب غير صحيح" });
  const pool = req.app.locals.pool;
  let client;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    const owned = await client.query(
      "SELECT o.id,o.order_number,o.status FROM orders o JOIN stores s ON s.id=o.store_id WHERE o.id=$1 AND s.owner_user_id=$2 FOR UPDATE OF o",
      [id, req.user.id]
    );
    if (!owned.rows.length) {
      await client.query("ROLLBACK");
      return res.status(404).json({ success:false, message:"الطلب غير موجود في متجرك" });
    }
    const linked = await client.query(
      "SELECT EXISTS(SELECT 1 FROM reviews WHERE order_id=$1) AS has_review, EXISTS(SELECT 1 FROM delivery_shipments WHERE order_id=$1) AS has_shipment",
      [id]
    );
    if (linked.rows[0].has_review || linked.rows[0].has_shipment) {
      await client.query("ROLLBACK");
      return res.status(409).json({success:false,message:"لا يمكن حذف هذا الطلب لأنه مرتبط بتقييم أو شحنة. احتفظ به في السجل بدلاً من حذفه."});
    }
    // If an accepted order is removed before completion, return its deducted stock.
    // Completed orders remain deducted because they represent fulfilled sales.
    if (["accepted", "preparing", "ready"].includes(owned.rows[0].status)) {
      const items = await client.query(
        "SELECT product_id,quantity FROM order_items WHERE order_id=$1",
        [id]
      );
      for (const item of items.rows) {
        if (!item.product_id) continue;
        await client.query(
          "UPDATE products SET stock_quantity=stock_quantity+$1,updated_at=NOW() WHERE id=$2 AND stock_quantity IS NOT NULL",
          [item.quantity,item.product_id]
        );
      }
    }
    await client.query("DELETE FROM notifications WHERE related_order_id=$1", [id]);
    await client.query("DELETE FROM order_status_history WHERE order_id=$1", [id]);
    await client.query("DELETE FROM order_items WHERE order_id=$1", [id]);
    await client.query("DELETE FROM orders WHERE id=$1", [id]);
    await client.query("COMMIT");
    return res.json({ success:true, message:"تم حذف الطلب", order_number:owned.rows[0].order_number });
  } catch (error) {
    if (client) { try { await client.query("ROLLBACK"); } catch {} }
    console.error("Delete seller order error:", error.message);
    return res.status(500).json({ success:false, message:"تعذر حذف الطلب حالياً" });
  } finally {
    if (client) client.release();
  }
});

module.exports = router;
