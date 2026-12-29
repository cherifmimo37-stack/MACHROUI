package dz.machroui.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

public class MachrouiMessagingService extends FirebaseMessagingService {
    private static final String CHANNEL_ID = "machroui_orders_v2";

    @Override public void onNewToken(String token) {
        super.onNewToken(token);
        // The authenticated WebView registers the token with the account on its next visit.
    }

    @Override public void onMessageReceived(RemoteMessage message) {
        super.onMessageReceived(message);
        Map<String,String> data = message.getData();
        String title = data.containsKey("title") ? data.get("title") : (message.getNotification()!=null && message.getNotification().getTitle()!=null ? message.getNotification().getTitle() : "مشروعي");
        String body = data.containsKey("body") ? data.get("body") : (message.getNotification()!=null && message.getNotification().getBody()!=null ? message.getNotification().getBody() : "لديك تحديث جديد");
        String target = data.containsKey("url") ? data.get("url") : "/login.html";
        if (!target.startsWith("/") || target.startsWith("//")) target = "/login.html";
        showNotification(title, body, target);
    }

    private void ensureChannel(NotificationManager manager) {
        if (Build.VERSION.SDK_INT >= 26 && manager.getNotificationChannel(CHANNEL_ID) == null) {
            NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "طلبات مشروعي بصوت", NotificationManager.IMPORTANCE_HIGH);
            channel.setDescription("تنبيهات صوتية واهتزازية للطلبات وتحديثاتها");
            channel.enableVibration(true);
            channel.setVibrationPattern(new long[]{0, 350, 180, 350});
            channel.setSound(Uri.parse("content://settings/system/notification_sound"),
                new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build());
            channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            manager.createNotificationChannel(channel);
        }
    }

    private android.graphics.Bitmap getAppLogoBitmap() {
        Drawable drawable = androidx.core.content.ContextCompat.getDrawable(this, R.drawable.ic_launcher);
        if (drawable == null) return null;
        int size = (int) (getResources().getDisplayMetrics().density * 64);
        Bitmap bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);
        drawable.setBounds(0, 0, size, size);
        drawable.draw(canvas);
        return bitmap;
    }

    private void showNotification(String title, String body, String target) {
        NotificationManager manager = getSystemService(NotificationManager.class);
        ensureChannel(manager);
        Intent intent = new Intent(this, MainActivity.class);
        intent.putExtra("notification_url", target);
        intent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pending = PendingIntent.getActivity(this, (int)System.currentTimeMillis(), intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification)
            .setLargeIcon(getAppLogoBitmap())
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setDefaults(NotificationCompat.DEFAULT_SOUND | NotificationCompat.DEFAULT_VIBRATE)
            .setAutoCancel(true)
            .setColor(Color.rgb(91,52,126))
            .setContentIntent(pending);
        manager.notify((int)(System.currentTimeMillis() & 0x7fffffff), builder.build());
    }
}
