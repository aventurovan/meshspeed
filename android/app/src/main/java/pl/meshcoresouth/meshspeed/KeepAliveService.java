package pl.meshcoresouth.meshspeed;

import android.Manifest;
import android.app.Notification;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import org.json.JSONObject;

/**
 * Stałe powiadomienie „połączony z radiem” — Android nie zamyka aplikacji, gdy działa w tle.
 * Pokazuje baterię, węzły w zasięgu, nowe wiadomości i ostatnią wiadomość; przyciski Discovery, Wyślij advert, Rozłącz.
 * Na Androidzie 16 prosi o „Live Update” (znacznik na pasku stanu: „72% · 16”).
 */
public class KeepAliveService extends Service {
    static final int ID = 4711;
    static volatile boolean running = false;
    static String fallback = "";

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        MeshCarPlugin.createChannels(this);
        String text = intent != null ? intent.getStringExtra("text") : null;
        if (text != null) fallback = text;
        running = true;
        int type = Build.VERSION.SDK_INT >= 29 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE : 0;
        try { ServiceCompat.startForeground(this, ID, build(this), type); } catch (Exception e) { running = false; stopSelf(); }
        return START_STICKY;
    }
    @Override public void onDestroy() { running = false; super.onDestroy(); }
    @Override public IBinder onBind(Intent i) { return null; }

    static void refresh(Context c) {
        if (!running) return;
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(c, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return;
        try { NotificationManagerCompat.from(c).notify(ID, build(c)); } catch (Exception ignored) {}
    }

    static Notification build(Context c) {
        JSONObject s = WidgetState.get(c);
        boolean has = s.has("name") && s.optBoolean("connected");
        String title, line, big;
        if (has) {
            int batt = s.optInt("batt", -1), unread = s.optInt("unread", 0);
            String volt = s.optString("volt", "");
            title = s.optString("name", "MeshSpeed") + " · połączono";
            StringBuilder b = new StringBuilder();
            if (batt >= 0) b.append("Bateria ").append(batt).append('%').append(volt.isEmpty() ? "" : " (" + volt + ")").append(" · ");
            b.append(s.optInt("near", 0)).append(" w zasięgu");
            if (unread > 0) b.append(" · ").append(unread).append(unread == 1 ? " nowa wiadomość" : " nowych");
            line = b.toString();
            String lc = s.optString("lastConv", ""), lt = s.optString("lastText", "");
            big = lt.isEmpty() ? line : line + "\n" + (lc.isEmpty() ? lt : lc + " · " + lt);
        } else {
            title = "MeshSpeed połączony z radiem"; line = fallback == null ? "" : fallback; big = line;
        }
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, MeshCarPlugin.CH_SVC).setSmallIcon(R.drawable.ic_stat_meshspeed)
            .setContentTitle(title).setContentText(line).setStyle(new NotificationCompat.BigTextStyle().bigText(big))
            .setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false).setColor(0xFFFF9F43)
            .setCategory(NotificationCompat.CATEGORY_STATUS).setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(WidgetState.openApp(c, "pulpit", 500));
        if (has) {
            b.addAction(R.drawable.ic_w_disc, "Discovery", WidgetState.action(c, "discovery", 501, true));
            b.addAction(R.drawable.ic_w_advert, "Wyślij advert", WidgetState.action(c, "advert", 502, true));
            b.addAction(R.drawable.ic_w_unlink, "Rozłącz", WidgetState.action(c, "disconnect", 503, true));
        }
        Notification n = b.build();
        if (has && Build.VERSION.SDK_INT >= 36) { // Android 16: Live Update (promowane stałe powiadomienie + znacznik na pasku stanu)
            try {
                Notification.Builder nb = Notification.Builder.recoverBuilder(c, n);
                nb.getClass().getMethod("setRequestPromotedOngoing", boolean.class).invoke(nb, true);
                int batt = s.optInt("batt", -1), unread = s.optInt("unread", 0);
                String chip = (batt >= 0 ? batt + "%" : "MS") + (unread > 0 ? " · " + unread : "");
                nb.getClass().getMethod("setShortCriticalText", String.class).invoke(nb, chip);
                n = nb.build();
            } catch (Throwable ignored) { /* starszy Android albo inna nazwa metody — zwykłe powiadomienie */ }
        }
        return n;
    }
}
