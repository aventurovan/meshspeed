package pl.meshcoresouth.meshspeed;

import android.annotation.SuppressLint;
import android.content.Intent;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;
import org.json.JSONObject;

/** Kafelek szybkich ustawień „MeshSpeed”: stan połączenia i bateria, dotknięcie otwiera aplikację. */
public class MeshTile extends TileService {
    @Override public void onStartListening() { refresh(); }

    void refresh() {
        Tile t = getQsTile();
        if (t == null) return;
        JSONObject s = WidgetState.get(this);
        boolean ok = WidgetState.live(s);
        t.setLabel("MeshSpeed");
        if (Build.VERSION.SDK_INT >= 29) t.setSubtitle(ok ? "połączono · " + WidgetState.battText(s) : "rozłączono");
        t.setState(ok ? Tile.STATE_ACTIVE : Tile.STATE_INACTIVE);
        t.setIcon(Icon.createWithResource(this, R.drawable.ic_stat_meshspeed));
        t.updateTile();
    }

    @SuppressLint("StartActivityAndCollapseDeprecated")
    static void open(TileService ts, String action, int req) {
        if (Build.VERSION.SDK_INT >= 34) ts.startActivityAndCollapse(WidgetState.openApp(ts, action, req));
        else {
            Intent i = new Intent(ts, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).putExtra("msAction", action);
            ts.startActivityAndCollapse(i);
        }
    }

    @Override public void onClick() { open(this, "pulpit", 400); }
}
