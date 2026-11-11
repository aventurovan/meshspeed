package pl.meshcoresouth.meshspeed.car;

import androidx.annotation.NonNull;
import androidx.car.app.CarContext;
import androidx.car.app.model.Action;
import androidx.car.app.model.ItemList;
import androidx.car.app.model.ListTemplate;
import androidx.car.app.model.Row;
import androidx.car.app.model.Template;
import org.json.JSONArray;
import org.json.JSONObject;

/** Ostatnie pingi Mappera: repeater, SNR u nas i u repeatera, odległość. */
public class PingsScreen extends LiveScreen {
    PingsScreen(@NonNull CarContext c) { super(c); }

    @NonNull @Override
    public Template onGetTemplate() {
        ItemList.Builder l = new ItemList.Builder();
        JSONArray p = CarState.arr("pings");
        int max = Math.min(p.length(), 6);
        for (int i = 0; i < max; i++) {
            JSONObject x = p.optJSONObject(i);
            if (x == null) continue;
            Row.Builder b = new Row.Builder().setTitle(x.optString("name", "brak odpowiedzi"));
            b.addText(x.has("snr") ? Ui.join(Ui.snr(x.optDouble("snr")), x.optString("sub", "")) : x.optString("sub", ""));
            l.addItem(b.build());
        }
        if (max == 0) l.setNoItemsMessage("Jeszcze nie było pingów w tej sesji");
        return new ListTemplate.Builder().setTitle("Ostatnie pingi").setHeaderAction(Action.BACK).setSingleList(l.build()).build();
    }
}
