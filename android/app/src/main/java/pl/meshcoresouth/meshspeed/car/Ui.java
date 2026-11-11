package pl.meshcoresouth.meshspeed.car;

import androidx.car.app.model.CarColor;
import androidx.car.app.model.CarLocation;
import androidx.car.app.model.CarText;
import androidx.car.app.model.DistanceSpan;
import androidx.car.app.model.ForegroundCarColorSpan;
import androidx.car.app.model.Metadata;
import androidx.car.app.model.Place;
import androidx.car.app.model.PlaceMarker;
import androidx.car.app.model.Row;
import android.text.SpannableString;
import android.text.Spanned;
import org.json.JSONObject;
import java.util.Locale;

/** Wspólne elementy ekranów w aucie. */
final class Ui {
    private Ui() {}
    static final CarColor ACCENT = CarColor.createCustom(0xFFFF9F43, 0xFFFF9F43);

    static CarColor snrColor(double snr) {
        if (snr >= 5) return CarColor.GREEN;
        if (snr >= 0) return CarColor.YELLOW;
        return CarColor.RED;
    }
    static String num(double v, int d) { return String.format(new Locale("pl", "PL"), "%." + d + "f", v); }
    static String signed(double v) { return (v > 0 ? "+" : "") + num(v, 1); }

    /** „8,5 dB” w kolorze SNR */
    static CharSequence snr(double v) {
        SpannableString s = new SpannableString(num(v, 1) + " dB");
        s.setSpan(ForegroundCarColorSpan.create(snrColor(v)), 0, s.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        return s;
    }

    /** wiersz repeatera z punktem na mapie (numer zgodny z markerem) */
    static Row repRow(JSONObject r, int n, boolean withPlace, androidx.car.app.model.OnClickListener click) {
        Row.Builder b = new Row.Builder().setTitle(n + ". " + r.optString("name", "?"));
        String sub = r.optString("sub", "");
        CharSequence line = r.has("snr") ? join(snr(r.optDouble("snr")), sub) : sub;
        b.addText(line);
        if (withPlace && r.has("lat") && r.has("lon")) {
            PlaceMarker.Builder m = new PlaceMarker.Builder().setLabel(String.valueOf(n));
            if (r.has("snr")) m.setColor(snrColor(r.optDouble("snr")));
            b.setMetadata(new Metadata.Builder().setPlace(new Place.Builder(CarLocation.create(r.optDouble("lat"), r.optDouble("lon"))).setMarker(m.build()).build()).build());
        }
        if (click != null) b.setOnClickListener(click);
        return b.build();
    }
    static CharSequence join(CharSequence a, String b) {
        if (b == null || b.isEmpty()) return a;
        android.text.SpannableStringBuilder s = new android.text.SpannableStringBuilder(a);
        s.append(" · ").append(b);
        return s;
    }
}
