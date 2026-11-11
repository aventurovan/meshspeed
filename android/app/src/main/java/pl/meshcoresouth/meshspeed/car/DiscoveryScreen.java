package pl.meshcoresouth.meshspeed.car;

import androidx.annotation.NonNull;
import androidx.car.app.CarContext;
import androidx.car.app.model.Action;
import androidx.car.app.model.ActionStrip;
import androidx.car.app.model.ItemList;
import androidx.car.app.model.PlaceListMapTemplate;
import androidx.car.app.model.Row;
import androidx.car.app.model.Template;
import org.json.JSONArray;
import org.json.JSONObject;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** Discovery: czekanie na odpowiedzi, potem kto odpowiedział (z punktami na mapie). */
public class DiscoveryScreen extends LiveScreen {
    private long since;
    DiscoveryScreen(@NonNull CarContext c, long since) { super(c); this.since = since; }

    @NonNull @Override
    public Template onGetTemplate() {
        JSONObject d = CarState.obj("discovery");
        PlaceListMapTemplate.Builder t = new PlaceListMapTemplate.Builder().setHeaderAction(Action.BACK);
        if (MainScreen.locationOk(getCarContext())) t.setCurrentLocationEnabled(true);
        boolean done = d.optLong("at", 0) >= since - 1000 && !d.optBoolean("running", false);
        if (!done) return t.setTitle("Discovery — pytam repeatery…").setLoading(true).build();
        t.setTitle("Discovery · " + new SimpleDateFormat("HH:mm", Locale.getDefault()).format(new Date(d.optLong("at"))));
        ItemList.Builder list = new ItemList.Builder();
        JSONArray hits = d.optJSONArray("hits");
        int n = hits == null ? 0 : hits.length(), max = Math.min(n, MainScreen.limit(getCarContext()) - 1);
        list.addItem(new Row.Builder().setTitle(n == 0 ? "Nikt nie odpowiedział" : "Odpowiedziało: " + n)
            .addText(d.optString("missing", "").isEmpty() ? "Discovery pyta repeatery w zasięgu bezpośrednim" : "Nie odpowiedziały: " + d.optString("missing")).build());
        for (int i = 0; i < max; i++) {
            final JSONObject r = hits.optJSONObject(i);
            if (r != null) list.addItem(Ui.repRow(r, i + 1, true, () -> getScreenManager().push(new DetailScreen(getCarContext(), r))));
        }
        t.setActionStrip(new ActionStrip.Builder().addAction(new Action.Builder().setTitle("Ponów").setBackgroundColor(Ui.ACCENT)
            .setOnClickListener(() -> { since = System.currentTimeMillis(); CarState.action("discovery", null); refreshNow(); }).build()).build());
        return t.setItemList(list.build()).build();
    }
}
