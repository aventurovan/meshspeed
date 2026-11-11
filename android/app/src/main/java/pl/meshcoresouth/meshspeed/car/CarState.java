package pl.meshcoresouth.meshspeed.car;

import org.json.JSONArray;
import org.json.JSONObject;
import java.util.concurrent.CopyOnWriteArrayList;

/** Stan widoczny w Android Auto — wypełniany z aplikacji (JS) przez wtyczkę MeshCar. Akcje z auta wracają do JS. */
public final class CarState {
    public interface Listener { void onState(); }
    public interface ActionSink { void onAction(String type, JSONObject data); }

    private static volatile JSONObject state = new JSONObject();
    private static final CopyOnWriteArrayList<Listener> listeners = new CopyOnWriteArrayList<>();
    private static volatile ActionSink sink;

    private CarState() {}

    public static JSONObject get() { return state; }
    public static void set(JSONObject s) { state = s == null ? new JSONObject() : s; for (Listener l : listeners) l.onState(); }
    public static void addListener(Listener l) { listeners.add(l); }
    public static void removeListener(Listener l) { listeners.remove(l); }
    public static void setSink(ActionSink s) { sink = s; }
    public static boolean appAlive() { return sink != null; }

    public static void action(String type, JSONObject data) {
        ActionSink s = sink;
        if (s != null) s.onAction(type, data == null ? new JSONObject() : data);
    }

    // pomocnicze odczyty
    public static JSONObject obj(String k) { JSONObject o = state.optJSONObject(k); return o == null ? new JSONObject() : o; }
    public static JSONArray arr(String k) { JSONArray a = state.optJSONArray(k); return a == null ? new JSONArray() : a; }
}
