package pl.meshcoresouth.meshspeed;

import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Połączenie TCP z radiem MeshCore przez WiFi (firmware 1.18+, port 5000). Jedno połączenie naraz.
 * JS: connect({host, port, timeout}) → {gen}; write({d: base64}); disconnect(). Zdarzenia: „data” {d: base64}, „closed” {gen}.
 */
@CapacitorPlugin(name = "MeshTcp")
public class MeshTcpPlugin extends Plugin {
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private volatile Socket sock;
    private volatile OutputStream out;
    private volatile int gen = 0;

    private void closeQuiet(Socket s) { if (s != null) try { s.close(); } catch (Exception ignored) {} }

    @PluginMethod public void connect(PluginCall call) {
        final String host = call.getString("host");
        final int port = call.getInt("port", 5000);
        final int timeout = call.getInt("timeout", 8000);
        if (host == null || host.isEmpty()) { call.reject("brak adresu"); return; }
        final int my = ++gen;
        closeQuiet(sock); sock = null; out = null;
        new Thread(() -> {
            Socket s = new Socket();
            try {
                s.setTcpNoDelay(true);
                s.setKeepAlive(true);
                s.connect(new InetSocketAddress(host, port), timeout);
            } catch (Exception e) {
                closeQuiet(s);
                call.reject("radio nie odpowiada pod " + host + ":" + port);
                return;
            }
            if (my != gen) { closeQuiet(s); call.reject("przerwano"); return; }
            try { out = s.getOutputStream(); } catch (Exception e) { closeQuiet(s); call.reject("błąd połączenia"); return; }
            sock = s;
            JSObject r = new JSObject(); r.put("gen", my);
            call.resolve(r);
            byte[] buf = new byte[2048];
            try {
                InputStream in = s.getInputStream();
                int n;
                while ((n = in.read(buf)) > 0) {
                    if (my != gen) break;
                    JSObject o = new JSObject();
                    o.put("d", Base64.encodeToString(buf, 0, n, Base64.NO_WRAP));
                    notifyListeners("data", o);
                }
            } catch (Exception ignored) { /* zamknięte */ }
            closeQuiet(s);
            if (my == gen) { // zerwane przez sieć albo radio, nie przez disconnect()
                sock = null; out = null;
                JSObject o = new JSObject(); o.put("gen", my);
                notifyListeners("closed", o);
            }
        }, "meshtcp-read").start();
    }

    @PluginMethod public void write(PluginCall call) {
        final String d = call.getString("d");
        final OutputStream o = out;
        if (d == null || o == null) { call.reject("brak połączenia"); return; }
        io.execute(() -> {
            try { o.write(Base64.decode(d, Base64.NO_WRAP)); o.flush(); call.resolve(); }
            catch (Exception e) { call.reject("błąd zapisu"); closeQuiet(sock); }
        });
    }

    @PluginMethod public void disconnect(PluginCall call) {
        gen++;
        final Socket s = sock; sock = null; out = null;
        io.execute(() -> closeQuiet(s));
        call.resolve();
    }

    @Override protected void handleOnDestroy() { gen++; closeQuiet(sock); io.shutdown(); }
}
