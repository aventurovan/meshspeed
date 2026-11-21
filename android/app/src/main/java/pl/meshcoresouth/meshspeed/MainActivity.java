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
        keepWebViewAlive();
        handle(getIntent());
    }
    /**
     * Praca w tle: domyślnie Android obniża priorytet procesu WebView, gdy aplikacji nie widać, i potem go zamraża —
     * JavaScript (odbiór wiadomości z radia, powiadomienia) stoi do chwili otwarcia aplikacji. Trzymamy pełny priorytet.
     */
    private void keepWebViewAlive() {
        try {
            android.webkit.WebView w = getBridge().getWebView();
            if (android.os.Build.VERSION.SDK_INT >= 26) w.setRendererPriorityPolicy(android.webkit.WebView.RENDERER_PRIORITY_IMPORTANT, false);
        } catch (Throwable ignored) { /* starszy WebView */ }
    }
    @Override public void onPause() { super.onPause(); resumeJs(); }
    @Override public void onStop() { super.onStop(); resumeJs(); }
    /** zegary JavaScript nie mogą stanąć po zejściu aplikacji z ekranu */
    private void resumeJs() {
        try { android.webkit.WebView w = getBridge().getWebView(); w.onResume(); w.resumeTimers(); } catch (Throwable ignored) { /* nic */ }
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
