package pl.meshcoresouth.meshspeed.car;

import android.os.Handler;
import android.os.Looper;
import androidx.annotation.NonNull;
import androidx.car.app.CarContext;
import androidx.car.app.model.Action;
import androidx.car.app.model.CarIcon;
import androidx.car.app.model.GridItem;
import androidx.car.app.model.GridTemplate;
import androidx.car.app.model.ItemList;
import androidx.car.app.model.Template;
import androidx.core.graphics.drawable.IconCompat;
import org.json.JSONObject;
import pl.meshcoresouth.meshspeed.R;

/** Mapper SF6 w aucie: start / zatrzymanie (dwa dotknięcia w 3 s), Discovery, ostatnie pingi. */
public class MapperScreen extends LiveScreen {
    private long stopArmed = 0;
    MapperScreen(@NonNull CarContext c) { super(c); }
    private CarIcon icon(int res) { return new CarIcon.Builder(IconCompat.createWithResource(getCarContext(), res)).build(); }

    @NonNull @Override
    public Template onGetTemplate() {
        JSONObject mp = CarState.obj("mapper");
        boolean running = mp.optBoolean("running"), armed = System.currentTimeMillis() - stopArmed < 3000;
        ItemList.Builder l = new ItemList.Builder();
        l.addItem(new GridItem.Builder().setTitle(running ? (armed ? "Dotknij ponownie" : "Zatrzymaj") : "Start mapowania")
            .setText(running ? mp.optString("short", "") : mp.optString("ready", "ping co 20 s"))
            .setImage(icon(running ? R.drawable.ic_car_stop : R.drawable.ic_car_play), GridItem.IMAGE_TYPE_LARGE)
            .setOnClickListener(() -> {
                if (!running) { CarState.action("mapperStart", null); return; }
                if (System.currentTimeMillis() - stopArmed < 3000) { stopArmed = 0; CarState.action("mapperStop", null); }
                else { stopArmed = System.currentTimeMillis(); refreshNow(); new Handler(Looper.getMainLooper()).postDelayed(this::refreshNow, 3100); }
            }).build());
        l.addItem(new GridItem.Builder().setTitle("Discovery").setText("kto mnie słyszy").setImage(icon(R.drawable.ic_car_discovery), GridItem.IMAGE_TYPE_LARGE)
            .setOnClickListener(() -> { long at = System.currentTimeMillis(); CarState.action("discovery", null); getScreenManager().push(new DiscoveryScreen(getCarContext(), at)); }).build());
        l.addItem(new GridItem.Builder().setTitle("Ostatnie pingi").setText(mp.optString("lastShort", "—")).setImage(icon(R.drawable.ic_car_pings), GridItem.IMAGE_TYPE_LARGE)
            .setOnClickListener(() -> getScreenManager().push(new PingsScreen(getCarContext()))).build());
        return new GridTemplate.Builder().setTitle("Mapper SF6 · " + mp.optString("state", "wyłączony")).setHeaderAction(Action.BACK).setSingleList(l.build()).build();
    }
}
