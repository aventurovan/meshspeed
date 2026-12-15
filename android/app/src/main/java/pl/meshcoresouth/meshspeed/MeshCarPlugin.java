package pl.meshcoresouth.meshspeed;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.Person;
import androidx.core.app.RemoteInput;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import org.json.JSONArray;
import org.json.JSONObject;
import pl.meshcoresouth.meshspeed.car.CarState;

/**
 * MeshSpeed ↔ Android: stan dla Android Auto, powiadomienia o wiadomościach (czytane i obsługiwane przez Android Auto),
 * usługa pierwszoplanowa trzymająca aplikację przy życiu, gdy radio jest połączone.
 */
@CapacitorPlugin(name = "MeshCar", permissions = { @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS }) })
public class MeshCarPlugin extends Plugin {
    static final String CH_MSG = "wiadomosci", CH_SVC = "polaczenie", CH_MAP = "mapper";
    static final int MAP_ID = 7701;
    static MeshCarPlugin instance;

    @Override public void load() {
        instance = this;
        createChannels(getContext());
        CarState.setSink((type, data) -> {
            JSObject o = new JSObject(); o.put("type", type);
            try { o.put("data", JSObject.fromJSONObject(data)); } catch (Exception e) { o.put("data", new JSObject()); }
            notifyListeners("action", o, true);
        });
        if (pending != null) { String p = pending; pending = null; deliver(p); }
    }

    /** akcja z widżetu, powiadomienia, kafelka albo skrótu → JS (zdarzenie „action”, typ „w”) */
    static String pending;
    static void deliver(String a) {
        MeshCarPlugin p = instance;
        if (p == null) { pending = a; return; }
        JSObject o = new JSObject(); o.put("type", "w");
        JSObject d = new JSObject(); d.put("a", a); o.put("data", d);
        p.notifyListeners("action", o, true);
    }

    /** Usunięcie parowania Bluetooth z radiem (po wgraniu firmware telefon ma stare klucze). {address} → {removed}. */
    @PluginMethod public void unpair(PluginCall call) {
        JSObject r = new JSObject();
        boolean removed = false;
        try {
            String address = call.getString("address");
            android.bluetooth.BluetoothManager bm = (android.bluetooth.BluetoothManager) getContext().getSystemService(android.content.Context.BLUETOOTH_SERVICE);
            android.bluetooth.BluetoothDevice d = bm.getAdapter().getRemoteDevice(address);
            if (d.getBondState() == android.bluetooth.BluetoothDevice.BOND_NONE) removed = true; // nie było parowania
            else {
                Object ok = d.getClass().getMethod("removeBond").invoke(d);
                removed = Boolean.TRUE.equals(ok);
            }
        } catch (Throwable ignored) { /* brak zgody albo system nie pozwala — aplikacja otworzy ustawienia Bluetooth */ }
        r.put("removed", removed);
        call.resolve(r);
    }

    /** Otwarcie adresu http(s) z wiadomości w przeglądarce systemowej. */
    @PluginMethod public void openUrl(PluginCall call) {
        String url = call.getString("url", "");
        if (!url.startsWith("http://") && !url.startsWith("https://")) { call.reject("zły adres"); return; }
        try {
            getContext().startActivity(new Intent(Intent.ACTION_VIEW, android.net.Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            call.resolve();
        } catch (Exception e) { call.reject("brak przeglądarki"); }
    }

    /** Czy system ogranicza aplikację w tle (optymalizacja baterii). → {unrestricted} */
    @PluginMethod public void backgroundState(PluginCall call) {
        JSObject r = new JSObject();
        boolean ok = true;
        try {
            android.os.PowerManager pm = (android.os.PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
            ok = pm.isIgnoringBatteryOptimizations(getContext().getPackageName());
        } catch (Throwable ignored) { /* brak danych — nie straszymy */ }
        r.put("unrestricted", ok);
        call.resolve(r);
    }
    /** Prośba o wyłączenie optymalizacji baterii dla MeshSpeed (okno systemowe) albo ekran ustawień aplikacji. */
    @PluginMethod public void requestBackground(PluginCall call) {
        Context c = getContext();
        try {
            c.startActivity(new Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, android.net.Uri.parse("package:" + c.getPackageName())).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (Throwable e) {
            try { c.startActivity(new Intent(android.provider.Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); }
            catch (Throwable e2) { call.reject("nie udało się otworzyć ustawień"); return; }
        }
        call.resolve();
    }

    /** Krótka wibracja „klik” (przytrzymanie wiadomości) — systemowa, bez dodatkowych uprawnień. */
    @PluginMethod public void haptic(PluginCall call) {
        if (getActivity() == null) { call.resolve(); return; }
        getActivity().runOnUiThread(() -> {
            try {
                android.view.View v = getBridge().getWebView();
                v.performHapticFeedback(android.view.HapticFeedbackConstants.LONG_PRESS, android.view.HapticFeedbackConstants.FLAG_IGNORE_VIEW_SETTING);
            } catch (Throwable ignored) { /* brak wibracji */ }
        });
        call.resolve();
    }

    /** blokada uśpienia procesora na czas mapowania (pingi i GPS działają przy zgaszonym ekranie) */
    private android.os.PowerManager.WakeLock cpuLock;
    @PluginMethod public void cpuLock(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        try {
            if (on) {
                if (cpuLock == null) {
                    android.os.PowerManager pm = (android.os.PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
                    cpuLock = pm.newWakeLock(android.os.PowerManager.PARTIAL_WAKE_LOCK, "meshspeed:mapping");
                    cpuLock.setReferenceCounted(false);
                }
                if (!cpuLock.isHeld()) cpuLock.acquire(8L * 60 * 60 * 1000);
            } else if (cpuLock != null && cpuLock.isHeld()) {
                cpuLock.release();
            }
            JSObject r = new JSObject();
            r.put("held", cpuLock != null && cpuLock.isHeld());
            call.resolve(r);
        } catch (Exception e) {
            call.reject("Blokada uśpienia niedostępna: " + e.getMessage());
        }
    }

    /** krótkie piknięcie (odpowiedź repeatera podczas mapowania) — gra także przy zgaszonym ekranie */
    private android.media.ToneGenerator tone;
    @PluginMethod public void beep(PluginCall call) {
        try {
            if (tone == null) tone = new android.media.ToneGenerator(android.media.AudioManager.STREAM_MUSIC, 80);
            tone.startTone(android.media.ToneGenerator.TONE_PROP_BEEP, 120);
        } catch (Exception ignored) { /* brak dźwięku */ }
        call.resolve();
    }

    /** tło aplikacji = tapeta telefonu: okno i WebView przezroczyste, system rysuje tapetę pod spodem */
    @PluginMethod public void wallpaper(PluginCall call) {
        final boolean on = call.getBoolean("on", false);
        if (getActivity() == null) { call.resolve(); return; }
        getActivity().runOnUiThread(() -> {
            try {
                android.view.Window w = getActivity().getWindow();
                android.view.View v = getBridge().getWebView();
                if (on) {
                    w.setFormat(android.graphics.PixelFormat.TRANSLUCENT);
                    w.addFlags(android.view.WindowManager.LayoutParams.FLAG_SHOW_WALLPAPER);
                    w.setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(android.graphics.Color.TRANSPARENT));
                    v.setBackgroundColor(android.graphics.Color.TRANSPARENT);
                } else {
                    w.clearFlags(android.view.WindowManager.LayoutParams.FLAG_SHOW_WALLPAPER);
                    w.setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(0xFF0D0F12));
                    v.setBackgroundColor(0xFF0D0F12);
                }
            } catch (Throwable ignored) { /* zostaje zwykłe tło */ }
        });
        call.resolve();
    }

    /** stan dla widżetów, stałego powiadomienia i kafelków */
    @PluginMethod public void widgets(PluginCall call) {
        try { WidgetState.set(getContext(), new JSONObject(call.getData().toString())); } catch (Exception ignored) {}
        call.resolve();
    }
    @Override protected void handleOnDestroy() {
        try { if (cpuLock != null && cpuLock.isHeld()) cpuLock.release(); } catch (Exception ignored) { }
        try { if (tone != null) { tone.release(); tone = null; } } catch (Exception ignored) { }
        CarState.setSink(null); instance = null;
    }

    static void createChannels(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        NotificationChannel m = new NotificationChannel(CH_MSG, "Wiadomości", NotificationManager.IMPORTANCE_HIGH);
        m.setDescription("Nowe wiadomości z kanałów i prywatne");
        nm.createNotificationChannel(m);
        NotificationChannel s = new NotificationChannel(CH_SVC, "Połączenie z radiem", NotificationManager.IMPORTANCE_LOW);
        s.setDescription("Stałe powiadomienie, gdy MeshSpeed jest połączony z radiem");
        nm.createNotificationChannel(s);
        NotificationChannel mp = new NotificationChannel(CH_MAP, "Mapper", NotificationManager.IMPORTANCE_DEFAULT);
        mp.setDescription("Stan mapowania z przyciskami Start i Stop — także na zegarku Wear OS");
        mp.setSound(null, null); mp.enableVibration(false);
        nm.createNotificationChannel(mp);
    }

    /** stan dla ekranów w aucie */
    @PluginMethod public void update(PluginCall call) {
        try { CarState.set(new JSONObject(call.getData().toString())); } catch (Exception e) { CarState.set(new JSONObject()); }
        call.resolve();
    }

    @PluginMethod public void requestNotifications(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED) { JSObject r = new JSObject(); r.put("granted", true); call.resolve(r); return; }
        requestPermissionForAlias("notifications", call, "notifCb");
    }
    @PermissionCallback private void notifCb(PluginCall call) { JSObject r = new JSObject(); r.put("granted", getPermissionState("notifications") == PermissionState.GRANTED); call.resolve(r); }

    /**
     * powiadomienie rozmowy w stylu MessagingStyle (Android Auto je czyta i pozwala odpowiedzieć głosem)
     * dane: conv (id), title, group (bool), messages: [{sender, text, ts}]
     */
    @PluginMethod public void notifyConversation(PluginCall call) {
        Context c = getContext();
        String conv = call.getString("conv", "");
        int id = conv.hashCode();
        Person me = new Person.Builder().setName("Ty").setKey("me").build();
        NotificationCompat.MessagingStyle st = new NotificationCompat.MessagingStyle(me).setConversationTitle(call.getString("title"));
        st.setGroupConversation(Boolean.TRUE.equals(call.getBoolean("group", false)));
        JSArray msgs = call.getArray("messages", new JSArray());
        try {
            for (int i = 0; i < msgs.length(); i++) {
                JSONObject m = msgs.getJSONObject(i);
                Person p = m.optBoolean("mine") ? null : new Person.Builder().setName(m.optString("sender", "?")).setKey(m.optString("sender", "?")).build();
                st.addMessage(m.optString("text", ""), m.optLong("ts", System.currentTimeMillis()), p);
            }
        } catch (Exception ignored) {}
        int fl = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
        Intent ri = new Intent(c, MessageReceiver.class).setAction(MessageReceiver.REPLY).putExtra("conv", conv);
        PendingIntent replyPi = PendingIntent.getBroadcast(c, id, ri, fl);
        RemoteInput.Builder rib = new RemoteInput.Builder(MessageReceiver.KEY_TEXT).setLabel("Odpowiedz");
        JSArray ch = call.getArray("choices", new JSArray());
        if (ch.length() > 0) { // szybkie wiadomości jako gotowe odpowiedzi (telefon i zegarek Wear OS)
            CharSequence[] cs = new CharSequence[ch.length()];
            for (int i = 0; i < cs.length; i++) cs[i] = ch.optString(i, "");
            rib.setChoices(cs);
        }
        RemoteInput input = rib.build();
        NotificationCompat.Action reply = new NotificationCompat.Action.Builder(R.drawable.ic_stat_meshspeed, "Odpowiedz", replyPi)
            .addRemoteInput(input).setAllowGeneratedReplies(true).setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_REPLY).setShowsUserInterface(false).build();
        Intent mi = new Intent(c, MessageReceiver.class).setAction(MessageReceiver.READ).putExtra("conv", conv);
        PendingIntent readPi = PendingIntent.getBroadcast(c, id + 1, mi, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Action read = new NotificationCompat.Action.Builder(R.drawable.ic_stat_meshspeed, "Przeczytane", readPi)
            .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_MARK_AS_READ).setShowsUserInterface(false).build();
        Intent open = c.getPackageManager().getLaunchIntentForPackage(c.getPackageName());
        if (open != null) open.putExtra("conv", conv);
        PendingIntent openPi = open == null ? null : PendingIntent.getActivity(c, id + 2, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, CH_MSG).setSmallIcon(R.drawable.ic_stat_meshspeed)
            .setStyle(st).setCategory(NotificationCompat.CATEGORY_MESSAGE).setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true).setOnlyAlertOnce(false).addAction(reply).addAction(read).setColor(0xFFFF9F43);
        if (openPi != null) b.setContentIntent(openPi);
        if (ContextCompat.checkSelfPermission(c, Manifest.permission.POST_NOTIFICATIONS) == android.content.pm.PackageManager.PERMISSION_GRANTED || Build.VERSION.SDK_INT < 33)
            NotificationManagerCompat.from(c).notify(id, b.build());
        call.resolve();
    }
    @PluginMethod public void clearConversation(PluginCall call) {
        NotificationManagerCompat.from(getContext()).cancel(call.getString("conv", "").hashCode());
        call.resolve();
    }

    /**
     * osobne, ciche powiadomienie Mappera (nie „stałe”, więc Android przenosi je na zegarek Wear OS):
     * run, since (ms), title, text, last → przycisk Stop albo Start (akcja trafia do aplikacji jak przyciski widżetu)
     */
    @PluginMethod public void mapperNotify(PluginCall call) {
        Context c = getContext();
        boolean run = Boolean.TRUE.equals(call.getBoolean("run", false));
        String act = run ? "mapperStop" : "mapperStart";
        Intent ai = new Intent(c, WidgetActionReceiver.class).setAction("pl.meshcoresouth.meshspeed.W_" + act).putExtra("a", act);
        PendingIntent api = PendingIntent.getBroadcast(c, MAP_ID + (run ? 1 : 2), ai, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        String text = call.getString("text", ""), last = call.getString("last", "");
        String big = last.isEmpty() ? text : text + "\n" + last;
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, CH_MAP).setSmallIcon(R.drawable.ic_stat_meshspeed)
            .setContentTitle(call.getString("title", "Mapper")).setContentText(text).setStyle(new NotificationCompat.BigTextStyle().bigText(big))
            .setSilent(true).setOnlyAlertOnce(true).setOngoing(false).setAutoCancel(false).setLocalOnly(false).setColor(0xFFFF9F43)
            .addAction(new NotificationCompat.Action.Builder(R.drawable.ic_stat_meshspeed, run ? "Stop" : "Start mapowania", api).build());
        if (run) {
            Double sd = call.getDouble("since"); long since = sd == null ? System.currentTimeMillis() : sd.longValue();
            b.setWhen(since).setShowWhen(true).setUsesChronometer(true);
        }
        Intent open = c.getPackageManager().getLaunchIntentForPackage(c.getPackageName());
        if (open != null) { open.putExtra("msAction", "mapper"); b.setContentIntent(PendingIntent.getActivity(c, MAP_ID, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)); }
        if (ContextCompat.checkSelfPermission(c, Manifest.permission.POST_NOTIFICATIONS) == android.content.pm.PackageManager.PERMISSION_GRANTED || Build.VERSION.SDK_INT < 33)
            NotificationManagerCompat.from(c).notify(MAP_ID, b.build());
        call.resolve();
    }
    @PluginMethod public void mapperClear(PluginCall call) {
        NotificationManagerCompat.from(getContext()).cancel(MAP_ID);
        call.resolve();
    }

    /** usługa pierwszoplanowa: aplikacja żyje w tle (radio, Android Auto, mapowanie przy zgaszonym ekranie) */
    @PluginMethod public void startKeepAlive(PluginCall call) {
        Intent i = new Intent(getContext(), KeepAliveService.class).putExtra("text", call.getString("text", "Połączony z radiem"));
        try { ContextCompat.startForegroundService(getContext(), i); } catch (Exception e) { call.reject(e.getMessage()); return; }
        call.resolve();
    }
    @PluginMethod public void stopKeepAlive(PluginCall call) {
        getContext().stopService(new Intent(getContext(), KeepAliveService.class));
        call.resolve();
    }

    static void emit(String type, JSONObject data) { CarState.action(type, data); }
}
