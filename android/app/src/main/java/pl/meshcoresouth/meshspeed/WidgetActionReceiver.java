package pl.meshcoresouth.meshspeed;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.widget.Toast;

/** Przyciski widżetu, powiadomienia i kafelka: Discovery, advert, rozłącz — wykonuje je aplikacja (JS) przez radio. */
public class WidgetActionReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        String a = i.getStringExtra("a");
        if (a == null) return;
        if (MeshCarPlugin.instance == null) { // aplikacja nie działa — pokaż stan rozłączony
            Toast.makeText(c, "Otwórz MeshSpeed i połącz radio", Toast.LENGTH_SHORT).show();
            WidgetState.updateAll(c);
            return;
        }
        MeshCarPlugin.deliver(a);
        String msg = "discovery".equals(a) ? "Discovery: pytam repeatery…" : "advert".equals(a) ? "Wysyłam advert flood…" : "disconnect".equals(a) ? "Rozłączam radio…" : "mapperStart".equals(a) ? "Mapper: start…" : "mapperStop".equals(a) ? "Mapper: zatrzymuję…" : null;
        if (msg != null) Toast.makeText(c, msg, Toast.LENGTH_SHORT).show();
    }
}
