package pl.meshcoresouth.meshspeed;

import android.graphics.drawable.Icon;
import android.os.Build;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;
import org.json.JSONObject;

/** Kafelek „Discovery”: pyta repeatery w zasięgu bez otwierania aplikacji (gdy radio jest połączone). */
public class DiscoveryTile extends TileService {
    @Override public void onStartListening() { refresh(null); }

    void refresh(String sub) {
        Tile t = getQsTile();
        if (t == null) return;
        JSONObject s = WidgetState.get(this);
        boolean ok = WidgetState.live(s) && MeshCarPlugin.instance != null;
        boolean running = s.optBoolean("discovery");
        t.setLabel("Discovery");
        if (Build.VERSION.SDK_INT >= 29) t.setSubtitle(sub != null ? sub : !ok ? "radio rozłączone" : running ? "pytam repeatery…" : "dotknij, by zapytać");
        t.setState(ok && running ? Tile.STATE_ACTIVE : Tile.STATE_INACTIVE);
        t.setIcon(Icon.createWithResource(this, R.drawable.ic_car_discovery));
        t.updateTile();
    }

    @Override public void onClick() {
        JSONObject s = WidgetState.get(this);
        if (WidgetState.live(s) && MeshCarPlugin.instance != null) { MeshCarPlugin.deliver("discovery"); refresh("pytam repeatery…"); }
        else MeshTile.open(this, "discovery", 401);
    }
}
