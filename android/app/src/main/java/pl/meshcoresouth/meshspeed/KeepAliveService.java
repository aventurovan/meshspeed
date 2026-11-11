package pl.meshcoresouth.meshspeed;

import android.app.Notification;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;

/** Stałe powiadomienie „MeshSpeed połączony z radiem” — Android nie zamyka aplikacji, gdy działa w tle. */
public class KeepAliveService extends Service {
    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        MeshCarPlugin.createChannels(this);
        String text = intent != null ? intent.getStringExtra("text") : null;
        Intent open = getPackageManager().getLaunchIntentForPackage(getPackageName());
        PendingIntent pi = open == null ? null : PendingIntent.getActivity(this, 7, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification n = new NotificationCompat.Builder(this, MeshCarPlugin.CH_SVC).setSmallIcon(R.drawable.ic_stat_meshspeed)
            .setContentTitle("MeshSpeed połączony z radiem").setContentText(text == null ? "" : text).setOngoing(true)
            .setOnlyAlertOnce(true).setColor(0xFFFF9F43).setContentIntent(pi).build();
        int type = Build.VERSION.SDK_INT >= 29 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE : 0;
        try { ServiceCompat.startForeground(this, 4711, n, type); } catch (Exception e) { stopSelf(); }
        return START_STICKY;
    }
    @Override public IBinder onBind(Intent i) { return null; }
}
