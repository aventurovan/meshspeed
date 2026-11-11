package pl.meshcoresouth.meshspeed.car;

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Handler;
import android.os.Looper;
import androidx.annotation.NonNull;
import androidx.car.app.CarContext;
import androidx.car.app.constraints.ConstraintManager;
import androidx.car.app.model.Action;
import androidx.car.app.model.ActionStrip;
import androidx.car.app.model.CarLocation;
import androidx.car.app.model.ItemList;
import androidx.car.app.model.Place;
import androidx.car.app.model.PlaceListMapTemplate;
import androidx.car.app.model.Row;
import androidx.car.app.model.Template;
import androidx.core.content.ContextCompat;
import org.json.JSONArray;
import org.json.JSONObject;

/** Ekran główny w aucie: wiersz Mappera + ostatnio usłyszane repeatery, mapa z punktami, Discovery i Mapper start/stop. */
public class MainScreen extends LiveScreen {
    private long stopArmed = 0;
    MainScreen(@NonNull CarContext c) { super(c); }

    static int limit(CarContext c) {
        try { return Math.max(3, c.getCarService(ConstraintManager.class).getContentLimit(ConstraintManager.CONTENT_LIMIT_TYPE_PLACE_LIST)); }
        catch (Exception e) { return 6; }
    }
    static boolean locationOk(CarContext c) {
        return ContextCompat.checkSelfPermission(c, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    @NonNull @Override
    public Template onGetTemplate() {
        PlaceListMapTemplate.Builder t = new PlaceListMapTemplate.Builder().setTitle("MeshSpeed").setHeaderAction(Action.APP_ICON);
        if (locationOk(getCarContext())) t.setCurrentLocationEnabled(true);
        ItemList.Builder list = new ItemList.Builder();
        if (!CarState.appAlive() || !CarState.get().optBoolean("connected", false)) {
            list.addItem(new Row.Builder().setTitle(CarState.appAlive() ? "Radio rozłączone" : "Otwórz MeshSpeed na telefonie")
                .addText(CarState.appAlive() ? "Połącz radio w aplikacji na telefonie" : "Aplikacja musi działać, żeby auto widziało radio").build());
            return t.setItemList(list.build()).build();
        }
        JSONObject mp = CarState.obj("mapper");
        boolean running = mp.optBoolean("running");
        list.addItem(new Row.Builder().setTitle("Mapper · " + mp.optString("state", running ? "aktywny" : "wyłączony"))
            .addText(mp.optString("line", "")).setBrowsable(true)
            .setOnClickListener(() -> getScreenManager().push(new MapperScreen(getCarContext()))).build());
        JSONArray reps = CarState.arr("reps");
        int max = Math.min(reps.length(), limit(getCarContext()) - 1);
        for (int i = 0; i < max; i++) {
            final JSONObject r = reps.optJSONObject(i);
            if (r == null) continue;
            list.addItem(Ui.repRow(r, i + 1, true, () -> getScreenManager().push(new DetailScreen(getCarContext(), r))));
        }
        if (reps.length() == 0) list.addItem(new Row.Builder().setTitle("Brak usłyszanych repeaterów").addText("Dotknij Discovery, żeby zapytać o zasięg").build());
        JSONObject me = CarState.obj("me");
        if (me.has("lat")) t.setAnchor(new Place.Builder(CarLocation.create(me.optDouble("lat"), me.optDouble("lon"))).build());

        boolean armed = System.currentTimeMillis() - stopArmed < 3000;
        Action mapper = new Action.Builder().setTitle(running ? (armed ? "Dotknij ponownie" : "Stop") : "Start")
            .setOnClickListener(() -> {
                if (!running) { CarState.action("mapperStart", null); return; }
                if (System.currentTimeMillis() - stopArmed < 3000) { stopArmed = 0; CarState.action("mapperStop", null); }
                else { stopArmed = System.currentTimeMillis(); refreshNow(); new Handler(Looper.getMainLooper()).postDelayed(this::refreshNow, 3100); }
            }).build();
        Action disc = new Action.Builder().setTitle("Discovery").setBackgroundColor(Ui.ACCENT)
            .setOnClickListener(() -> { long at = System.currentTimeMillis(); CarState.action("discovery", null); getScreenManager().push(new DiscoveryScreen(getCarContext(), at)); }).build();
        t.setActionStrip(new ActionStrip.Builder().addAction(mapper).addAction(disc).build());
        return t.setItemList(list.build()).build();
    }
}
