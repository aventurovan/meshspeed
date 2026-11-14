package pl.meshcoresouth.meshspeed;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.os.Build;
import android.service.quicksettings.TileService;
import android.view.View;
import android.widget.RemoteViews;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Stan dla widżetów, stałego powiadomienia i kafelków (podawany z aplikacji co kilka sekund, zapisany w SharedPreferences,
 * więc widżet pokazuje ostatni stan także po zamknięciu aplikacji).
 */
public final class WidgetState {
    static final String PREF = "meshw", KEY = "s";
    static final int TXT = 0xFFF0F3F1, MUT = 0xFFA9B8B0, GREEN = 0xFF6FD3A4, BLUE = 0xFF6CB6FF, TRACK = 0xFF2A3A33, ACCENT = 0xFFFF9F43;
    static final long STALE_MS = 10 * 60 * 1000L;

    private WidgetState() {}

    static JSONObject get(Context c) {
        try { return new JSONObject(c.getSharedPreferences(PREF, 0).getString(KEY, "{}")); } catch (Exception e) { return new JSONObject(); }
    }

    static void set(Context c, JSONObject s) {
        c.getSharedPreferences(PREF, 0).edit().putString(KEY, s.toString()).apply();
        updateAll(c);
        KeepAliveService.refresh(c);
        if (Build.VERSION.SDK_INT >= 24) {
            try { TileService.requestListeningState(c, new ComponentName(c, MeshTile.class)); } catch (Exception ignored) {}
            try { TileService.requestListeningState(c, new ComponentName(c, DiscoveryTile.class)); } catch (Exception ignored) {}
        }
    }

    /** połączony i stan świeży (aplikacja żyje) */
    static boolean live(JSONObject s) {
        return s.optBoolean("connected") && System.currentTimeMillis() - s.optLong("ts", 0) < STALE_MS;
    }

    static String battText(JSONObject s) { int b = s.optInt("batt", -1); return b >= 0 ? b + "%" : "—"; }

    static String unreadText(int n) {
        if (n == 0) return "Brak nowych wiadomości";
        if (n == 1) return "1 nieprzeczytana";
        int d = n % 10, h = n % 100;
        return n + (d >= 2 && d <= 4 && (h < 12 || h > 14) ? " nieprzeczytane" : " nieprzeczytanych");
    }

    static void updateAll(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        for (Class<?> cls : new Class<?>[] { WidgetSmall.class, WidgetMedium.class, WidgetLarge.class }) {
            try {
                int[] ids = m.getAppWidgetIds(new ComponentName(c, cls));
                if (ids == null || ids.length == 0) continue;
                RemoteViews v = render(c, cls);
                for (int id : ids) m.updateAppWidget(id, v);
            } catch (Exception ignored) {}
        }
    }

    /* ---------- akcje ---------- */
    static PendingIntent openApp(Context c, String action, int req) {
        Intent i = new Intent(c, MainActivity.class).setAction("pl.meshcoresouth.meshspeed.OPEN_" + action)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).putExtra("msAction", action);
        return PendingIntent.getActivity(c, req, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
    /** akcja bez otwierania aplikacji (gdy radio jest połączone); inaczej otwiera aplikację */
    static PendingIntent action(Context c, String action, int req, boolean connected) {
        if (!connected) return openApp(c, action, req);
        Intent i = new Intent(c, WidgetActionReceiver.class).setAction("pl.meshcoresouth.meshspeed.W_" + action).putExtra("a", action);
        return PendingIntent.getBroadcast(c, req, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /* ---------- pierścień jak na Pulpicie ---------- */
    static Bitmap ring(Context c, float dp, float pct, int color, String value, boolean percent) {
        float den = c.getResources().getDisplayMetrics().density;
        int px = Math.max(1, Math.round(dp * den));
        Bitmap b = Bitmap.createBitmap(px, px, Bitmap.Config.ARGB_8888);
        Canvas cv = new Canvas(b);
        float sw = px * 0.1f, r = (px - sw) / 2f;
        RectF o = new RectF(sw / 2f, sw / 2f, px - sw / 2f, px - sw / 2f);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(sw); p.setStrokeCap(Paint.Cap.ROUND);
        p.setColor(TRACK); cv.drawOval(o, p);
        float sweep = 360f * Math.max(0f, Math.min(1f, pct));
        if (sweep > 0.5f) { p.setColor(color); cv.drawArc(o, -90f, sweep, false, p); }
        Paint t = new Paint(Paint.ANTI_ALIAS_FLAG);
        t.setColor(TXT); t.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        t.setTextSize(px * (value.length() > 2 ? 0.27f : 0.32f));
        Paint pc = new Paint(t); pc.setTextSize(px * 0.16f); pc.setTypeface(Typeface.DEFAULT); pc.setColor(MUT);
        float w1 = t.measureText(value), w2 = percent ? pc.measureText("%") + px * 0.02f : 0f;
        float x = (px - w1 - w2) / 2f, y = px / 2f - (t.descent() + t.ascent()) / 2f;
        cv.drawText(value, x, y, t);
        if (percent) cv.drawText("%", x + w1 + px * 0.02f, y, pc);
        return b;
    }

    static void rings(Context c, RemoteViews v, JSONObject s, float dp) {
        int batt = s.optInt("batt", -1), near = s.optInt("near", 0);
        boolean ok = live(s);
        v.setImageViewBitmap(R.id.ringBatt, ring(c, dp, batt < 0 ? 0 : batt / 100f, GREEN, batt < 0 ? "—" : String.valueOf(batt), batt >= 0));
        v.setImageViewBitmap(R.id.ringNear, ring(c, dp, ok ? Math.min(1f, near / 8f) : 0f, BLUE, ok ? String.valueOf(near) : "—", false));
    }

    static void status(RemoteViews v, JSONObject s) {
        boolean ok = live(s);
        v.setTextViewText(R.id.status, ok ? "● połączono" : "○ rozłączono");
        v.setTextColor(R.id.status, ok ? GREEN : MUT);
    }

    /* ---------- widżety ---------- */
    static RemoteViews render(Context c, Class<?> cls) {
        JSONObject s = get(c);
        boolean ok = live(s);
        String pkg = c.getPackageName();
        if (cls == WidgetSmall.class) {
            RemoteViews v = new RemoteViews(pkg, R.layout.widget_small);
            rings(c, v, s, 52); status(v, s);
            v.setOnClickPendingIntent(R.id.root, openApp(c, "pulpit", 100));
            return v;
        }
        if (cls == WidgetMedium.class) {
            RemoteViews v = new RemoteViews(pkg, R.layout.widget_medium);
            v.setTextViewText(R.id.title, s.optString("name", "MeshSpeed"));
            status(v, s); rings(c, v, s, 50);
            int unread = s.optInt("unread", 0);
            v.setTextViewText(R.id.unread, unreadText(unread));
            String lc = s.optString("lastConv", ""), lt = s.optString("lastText", "");
            v.setTextViewText(R.id.last, lt.isEmpty() ? "" : (lc.isEmpty() ? lt : lc + " · " + lt));
            String adv = s.optString("adv", "");
            v.setTextViewText(R.id.adv, adv.isEmpty() ? (s.has("noise") && !s.isNull("noise") ? "szum " + s.optInt("noise") + " dBm" : "") : "advert: " + adv);
            v.setTextViewText(R.id.bChats, unread > 0 ? "Czaty (" + unread + ")" : "Czaty");
            v.setOnClickPendingIntent(R.id.root, openApp(c, "pulpit", 200));
            v.setOnClickPendingIntent(R.id.bDisc, action(c, "discovery", 201, ok));
            v.setOnClickPendingIntent(R.id.bAdv, action(c, "advert", 202, ok));
            v.setOnClickPendingIntent(R.id.bChats, openApp(c, "czaty", 203));
            return v;
        }
        RemoteViews v = new RemoteViews(pkg, R.layout.widget_large);
        v.setTextViewText(R.id.status, (s.optInt("batt", -1) >= 0 ? battText(s) : "") + (ok ? (s.optInt("batt", -1) >= 0 ? " · " : "") + s.optInt("near") + " w zasięgu" : (s.optInt("batt", -1) >= 0 ? " · " : "") + "rozłączono"));
        v.setTextColor(R.id.status, MUT);
        v.setOnClickPendingIntent(R.id.root, openApp(c, "czaty", 300));
        JSONArray cs = s.optJSONArray("convs");
        int n = cs == null ? 0 : cs.length();
        v.setViewVisibility(R.id.empty, n == 0 ? View.VISIBLE : View.GONE);
        int[] rows = { R.id.row0, R.id.row1, R.id.row2, R.id.row3 }, av = { R.id.av0, R.id.av1, R.id.av2, R.id.av3 },
            tt = { R.id.t0, R.id.t1, R.id.t2, R.id.t3 }, xx = { R.id.x0, R.id.x1, R.id.x2, R.id.x3 },
            hh = { R.id.h0, R.id.h1, R.id.h2, R.id.h3 }, uu = { R.id.u0, R.id.u1, R.id.u2, R.id.u3 }, sep = { 0, R.id.sep1, R.id.sep2, R.id.sep3 };
        for (int i = 0; i < 4; i++) {
            JSONObject o = i < n ? cs.optJSONObject(i) : null;
            int vis = o == null ? View.GONE : View.VISIBLE;
            v.setViewVisibility(rows[i], vis);
            if (i > 0) v.setViewVisibility(sep[i], vis);
            if (o == null) continue;
            String title = o.optString("title", "");
            String kind = o.optString("kind", "");
            v.setTextViewText(av[i], "ch".equals(kind) ? "#" : title.isEmpty() ? "?" : title.substring(0, 1).toUpperCase());
            v.setTextViewText(tt[i], title);
            v.setTextViewText(xx[i], o.optString("text", ""));
            v.setTextViewText(hh[i], o.optString("time", ""));
            int u = o.optInt("unread", 0);
            v.setViewVisibility(uu[i], u > 0 ? View.VISIBLE : View.INVISIBLE);
            v.setTextViewText(uu[i], String.valueOf(u));
            v.setOnClickPendingIntent(rows[i], openApp(c, "conv:" + o.optString("key", ""), 310 + i));
        }
        return v;
    }
}
