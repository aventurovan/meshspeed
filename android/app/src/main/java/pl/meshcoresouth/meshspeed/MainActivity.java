package pl.meshcoresouth.meshspeed;

import android.content.Intent;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

/** MeshSpeed — aktywność główna; rejestruje wtyczkę MeshCar (Android Auto, powiadomienia, praca w tle, widżety). */
public class MainActivity extends BridgeActivity {
    @Override public void onCreate(Bundle savedInstanceState) {
        registerPlugin(MeshCarPlugin.class);
        registerPlugin(MeshTcpPlugin.class);
        super.onCreate(savedInstanceState);
        handle(getIntent());
    }
    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handle(intent);
    }
    /** akcje z widżetów, kafelków, skrótów i powiadomień o wiadomościach (otwarcie rozmowy) */
    private void handle(Intent i) {
        if (i == null) return;
        String a = i.getStringExtra("msAction");
        if (a == null && i.getStringExtra("conv") != null) a = "conv:" + i.getStringExtra("conv");
        if (a == null) return;
        i.removeExtra("msAction"); i.removeExtra("conv");
        MeshCarPlugin.deliver(a);
    }
}
