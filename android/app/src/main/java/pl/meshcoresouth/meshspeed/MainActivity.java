package pl.meshcoresouth.meshspeed;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

/** MeshSpeed — aktywność główna; rejestruje wtyczkę MeshCar (Android Auto, powiadomienia, praca w tle). */
public class MainActivity extends BridgeActivity {
    @Override public void onCreate(Bundle savedInstanceState) {
        registerPlugin(MeshCarPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
