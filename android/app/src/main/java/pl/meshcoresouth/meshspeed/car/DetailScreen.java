package pl.meshcoresouth.meshspeed.car;

import android.content.Intent;
import android.net.Uri;
import androidx.annotation.NonNull;
import androidx.car.app.CarContext;
import androidx.car.app.Screen;
import androidx.car.app.model.Action;
import androidx.car.app.model.Pane;
import androidx.car.app.model.PaneTemplate;
import androidx.car.app.model.Row;
import androidx.car.app.model.Template;
import org.json.JSONArray;
import org.json.JSONObject;

/** Szczegóły repeatera: SNR w obie strony, odległość, trasa, kiedy; Discovery i nawigacja do niego. */
public class DetailScreen extends Screen {
    private final JSONObject r;
    DetailScreen(@NonNull CarContext c, JSONObject r) { super(c); this.r = r; }

    @NonNull @Override
    public Template onGetTemplate() {
        Pane.Builder p = new Pane.Builder();
        JSONArray rows = r.optJSONArray("details");
        if (rows != null) for (int i = 0; i < rows.length() && i < 4; i++) {
            JSONArray kv = rows.optJSONArray(i);
            if (kv != null) p.addRow(new Row.Builder().setTitle(kv.optString(0)).addText(kv.optString(1)).build());
        }
        if (rows == null || rows.length() == 0) p.addRow(new Row.Builder().setTitle(r.optString("sub", "—")).build());
        p.addAction(new Action.Builder().setTitle("Discovery").setBackgroundColor(Ui.ACCENT).setOnClickListener(() -> {
            long at = System.currentTimeMillis(); CarState.action("discovery", null); getScreenManager().push(new DiscoveryScreen(getCarContext(), at)); }).build());
        if (r.has("lat")) p.addAction(new Action.Builder().setTitle("Nawiguj").setOnClickListener(() -> {
            try { getCarContext().startCarApp(new Intent(CarContext.ACTION_NAVIGATE, Uri.parse("geo:" + r.optDouble("lat") + "," + r.optDouble("lon")))); } catch (Exception ignored) {}
        }).build());
        return new PaneTemplate.Builder(p.build()).setTitle(r.optString("name", "Repeater")).setHeaderAction(Action.BACK).build();
    }
}
