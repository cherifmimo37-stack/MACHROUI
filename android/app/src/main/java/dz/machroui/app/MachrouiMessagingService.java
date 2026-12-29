package dz.machroui.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.graphics.Color;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

public class MachrouiMessagingService extends FirebaseMessagingService {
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

    private void showNotification(String title, String body, String target) {
        String channelId = "machroui_orders_v1";
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= 26 && manager.getNotificationChannel(channelId) == null) {
            NotificationChannel channel = new NotificationChannel(channelId, "طلبات مشروعي", NotificationManager.IMPORTANCE_HIGH);
            channel.setDescription("تنبيهات الطلبات وتحديثاتها");
            channel.enableVibration(true);
            channel.setVibrationPattern(new long[]{0,250,120,250});
            channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            manager.createNotificationChannel(channel);
        }
        Intent intent = new Intent(this, MainActivity.class);
        intent.putExtra("notification_url", target);
        intent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pending = PendingIntent.getActivity(this, (int)System.currentTimeMillis(), intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification notification = new NotificationCompat.Builder(this, channelId)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setAutoCancel(true)
            .setColor(Color.rgb(91,52,126))
            .setContentIntent(pending)
            .build();
        manager.notify((int)(System.currentTimeMillis() & 0x7fffffff), notification);
    }
}
