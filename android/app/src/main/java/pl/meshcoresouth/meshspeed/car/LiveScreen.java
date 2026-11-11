package pl.meshcoresouth.meshspeed.car;

import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import androidx.annotation.NonNull;
import androidx.car.app.CarContext;
import androidx.car.app.Screen;
import androidx.lifecycle.DefaultLifecycleObserver;
import androidx.lifecycle.LifecycleOwner;

/** Ekran odświeżany przy zmianie stanu z aplikacji — najwyżej co 4 s (limit odświeżeń Android Auto). */
abstract class LiveScreen extends Screen implements CarState.Listener {
    private final Handler h = new Handler(Looper.getMainLooper());
    private long last = 0; private boolean queued = false;
    private final Runnable tick = () -> { queued = false; last = SystemClock.elapsedRealtime(); invalidate(); };

    LiveScreen(@NonNull CarContext c) {
        super(c);
        getLifecycle().addObserver(new DefaultLifecycleObserver() {
            @Override public void onStart(@NonNull LifecycleOwner o) { CarState.addListener(LiveScreen.this); }
            @Override public void onStop(@NonNull LifecycleOwner o) { CarState.removeListener(LiveScreen.this); h.removeCallbacks(tick); queued = false; }
        });
    }
    @Override public void onState() {
        if (queued) return;
        long wait = Math.max(0, 4000 - (SystemClock.elapsedRealtime() - last));
        queued = true; h.postDelayed(tick, wait);
    }
    void refreshNow() { h.removeCallbacks(tick); queued = false; last = SystemClock.elapsedRealtime(); invalidate(); }
}
