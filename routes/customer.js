const express = require("express");
const { requireAuth, requireRole } = require("../middleware/auth");
const router = express.Router();

function validUuid(value) {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

router.use((req,res,next)=>requireAuth(req.app.locals.pool)(req,res,next));
router.use(requireRole("customer"));

router.get("/orders",async(req,res)=>{
  try {
    const result=await req.app.locals.pool.query(
      "SELECT o.id,o.order_number,o.status,o.subtotal,o.delivery_fee,o.total_amount,o.wilaya,o.commune,o.delivery_address,o.created_at,s.name AS store_name,s.slug AS store_slug,(SELECT rv.id FROM reviews rv WHERE rv.order_id=o.id LIMIT 1) AS review_id,(SELECT rv.rating FROM reviews rv WHERE rv.order_id=o.id LIMIT 1) AS review_rating,COALESCE(json_agg(json_build_object('product_name',oi.product_name,'quantity',oi.quantity,'unit_price',oi.unit_price,'line_total',oi.line_total)) FILTER (WHERE oi.id IS NOT NULL),'[]'::json) AS items FROM orders o JOIN stores s ON s.id=o.store_id LEFT JOIN order_items oi ON oi.order_id=o.id WHERE o.customer_user_id=$1 GROUP BY o.id,s.name,s.slug ORDER BY o.created_at DESC LIMIT 100",
      [req.user.id]
    );
    return res.json({success:true,orders:result.rows});
  } catch(error) {
    console.error("Customer orders error:",error.message);
    return res.status(500).json({success:false,message:"تعذر تحميل طلباتك"});
  }
});


router.post("/orders/:orderId/review",async(req,res)=>{
  if(!validUuid(req.params.orderId))return res.status(400).json({success:false,message:"رقم الطلب غير صحيح"});
  const rating=Number(req.body?.rating);
  const comment=typeof req.body?.comment==="string"?req.body.comment.trim().slice(0,1000):"";
  if(!Number.isInteger(rating)||rating<1||rating>5)return res.status(400).json({success:false,message:"اختر تقييماً من نجمة إلى خمس نجوم"});
  try{
    const order=await req.app.locals.pool.query("SELECT id,store_id,status FROM orders WHERE id=$1 AND customer_user_id=$2 LIMIT 1",[req.params.orderId,req.user.id]);
    if(!order.rows.length)return res.status(404).json({success:false,message:"الطلب غير موجود في حسابك"});
    if(order.rows[0].status!=="completed")return res.status(409).json({success:false,message:"يمكن تقييم الطلب بعد اكتماله فقط"});
    const saved=await req.app.locals.pool.query("INSERT INTO reviews(order_id,store_id,customer_user_id,rating,comment) VALUES($1,$2,$3,$4,$5) ON CONFLICT(order_id) DO NOTHING RETURNING id,rating,comment,created_at",[req.params.orderId,order.rows[0].store_id,req.user.id,rating,comment]);
    if(!saved.rows.length)return res.status(409).json({success:false,message:"سبق لك تقييم هذا الطلب"});
    return res.status(201).json({success:true,message:"شكراً لك، تم إرسال تقييمك",review:saved.rows[0]});
  }catch(error){
    console.error("Customer review error:",error.message);
    return res.status(500).json({success:false,message:"تعذر حفظ التقييم"});
  }
});

router.get("/favorites",async(req,res)=>{
  try {
    const result=await req.app.locals.pool.query(
      "SELECT p.id,p.name,p.description,p.price,p.stock_quantity,s.name AS store_name,s.slug AS store_slug,ARRAY(SELECT pi.image_url FROM product_images pi WHERE pi.product_id=p.id ORDER BY pi.display_order) AS image_urls FROM favorites f JOIN products p ON p.id=f.product_id JOIN stores s ON s.id=p.store_id WHERE f.user_id=$1 AND p.product_status='active' AND s.store_status='active' ORDER BY f.created_at DESC",
      [req.user.id]
    );
    return res.json({success:true,favorites:result.rows});
  } catch(error) {
    console.error("Customer favorites error:",error.message);
    return res.status(500).json({success:false,message:"تعذر تحميل المفضلة"});
  }
});

router.post("/favorites/:productId",async(req,res)=>{
  if(!validUuid(req.params.productId)) return res.status(400).json({success:false,message:"معرّف المنتج غير صحيح"});
  try {
    const product=await req.app.locals.pool.query("SELECT p.id FROM products p JOIN stores s ON s.id=p.store_id WHERE p.id=$1 AND p.product_status='active' AND s.store_status='active'",[req.params.productId]);
    if(!product.rows.length) return res.status(404).json({success:false,message:"المنتج غير متوفر"});
    await req.app.locals.pool.query("INSERT INTO favorites(user_id,product_id) VALUES($1,$2) ON CONFLICT(user_id,product_id) DO NOTHING",[req.user.id,req.params.productId]);
    return res.status(201).json({success:true,message:"أُضيف المنتج إلى المفضلة"});
  } catch(error) {
    console.error("Add favorite error:",error.message);
    return res.status(500).json({success:false,message:"تعذرت إضافة المنتج للمفضلة"});
  }
});

router.delete("/favorites/:productId",async(req,res)=>{
  if(!validUuid(req.params.productId)) return res.status(400).json({success:false,message:"معرّف المنتج غير صحيح"});
  try {
    await req.app.locals.pool.query("DELETE FROM favorites WHERE user_id=$1 AND product_id=$2",[req.user.id,req.params.productId]);
    return res.json({success:true,message:"تم حذف المنتج من المفضلة"});
  } catch(error) {
    console.error("Remove favorite error:",error.message);
    return res.status(500).json({success:false,message:"تعذر تحديث المفضلة"});
  }
});

router.get("/notifications",async(req,res)=>{
  try {
    const result=await req.app.locals.pool.query("SELECT id,title,message,notification_type,related_order_id,is_read,created_at FROM notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50",[req.user.id]);
    return res.json({success:true,notifications:result.rows});
  } catch(error) {
    console.error("Customer notifications error:",error.message);
    return res.status(500).json({success:false,message:"تعذر تحميل الإشعارات"});
  }
});

router.patch("/notifications/:id/read",async(req,res)=>{
  if(!validUuid(req.params.id)) return res.status(400).json({success:false,message:"معرّف الإشعار غير صحيح"});
  try {
    const result=await req.app.locals.pool.query("UPDATE notifications SET is_read=TRUE WHERE id=$1 AND user_id=$2 RETURNING id",[req.params.id,req.user.id]);
    if(!result.rows.length) return res.status(404).json({success:false,message:"الإشعار غير موجود"});
    return res.json({success:true});
  } catch(error) {
    console.error("Customer notification update error:",error.message);
    return res.status(500).json({success:false,message:"تعذر تحديث الإشعار"});
  }
});

module.exports=router;
