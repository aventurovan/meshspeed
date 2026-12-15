package pl.meshcoresouth.meshspeed.dfu;

import android.net.Uri;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import no.nordicsemi.android.dfu.DfuBaseService;
import no.nordicsemi.android.dfu.DfuProgressListener;
import no.nordicsemi.android.dfu.DfuProgressListenerAdapter;
import no.nordicsemi.android.dfu.DfuServiceController;
import no.nordicsemi.android.dfu.DfuServiceInitiator;
import no.nordicsemi.android.dfu.DfuServiceListenerHelper;

/**
 * Aktualizacja firmware repeatera nRF52 przez Bluetooth: biblioteka Nordic DFU (legacy DFU bootloadera Adafruit/OTAFIX).
 * JS: MeshDfu.start({ deviceId (adres MAC), zip (base64), prn }) → zdarzenia „dfu”: { state, percent, speed, message }.
 */
@CapacitorPlugin(name = "MeshDfu")
public class MeshDfuPlugin extends Plugin {
    private DfuServiceController controller;

    private void emit(String state, JSObject extra) {
        JSObject d = extra != null ? extra : new JSObject();
        d.put("state", state);
        notifyListeners("dfu", d);
    }

    private final DfuProgressListener listener = new DfuProgressListenerAdapter() {
        @Override public void onDeviceConnecting(String a) { emit("connecting", null); }
        @Override public void onDfuProcessStarting(String a) { emit("starting", null); }
        @Override public void onEnablingDfuMode(String a) { emit("enabling", null); }
        @Override public void onProgressChanged(String a, int percent, float speed, float avgSpeed, int part, int parts) {
            JSObject d = new JSObject();
            d.put("percent", percent);
            d.put("speed", avgSpeed * 1000.0);   // biblioteka podaje B/ms
            d.put("part", part);
            d.put("parts", parts);
            emit("uploading", d);
        }
        @Override public void onFirmwareValidating(String a) { emit("validating", null); }
        @Override public void onDeviceDisconnecting(String a) { emit("disconnecting", null); }
        @Override public void onDfuCompleted(String a) { controller = null; emit("completed", null); }
        @Override public void onDfuAborted(String a) { controller = null; emit("aborted", null); }
        @Override public void onError(String a, int error, int errorType, String message) {
            controller = null;
            JSObject d = new JSObject();
            d.put("code", error);
            d.put("message", message);
            emit("error", d);
        }
    };

    @Override
    public void load() {
        DfuServiceListenerHelper.registerProgressListener(getContext(), listener);
    }

    @Override
    protected void handleOnDestroy() {
        DfuServiceListenerHelper.unregisterProgressListener(getContext(), listener);
    }

    @PluginMethod
    public void start(PluginCall call) {
        String address = call.getString("deviceId");
        String b64 = call.getString("zip");
        if (address == null || b64 == null) { call.reject("brak urządzenia albo pliku firmware"); return; }
        if (controller != null) { call.reject("aktualizacja już trwa"); return; }
        try {
            File f = new File(getContext().getCacheDir(), "dfu-firmware.zip");
            try (FileOutputStream out = new FileOutputStream(f)) { out.write(Base64.decode(b64, Base64.DEFAULT)); }
            DfuServiceInitiator ini = new DfuServiceInitiator(address.toUpperCase())
                .setDeviceName(call.getString("name"))
                .setKeepBond(Boolean.TRUE.equals(call.getBoolean("keepBond", false)))  // companion: parowanie z telefonem zostaje (bootloader dostaje je od aplikacji)
                .setForeground(false)
                .setDisableNotification(true)
                .setPacketsReceiptNotificationsEnabled(true)
                .setPacketsReceiptNotificationsValue(call.getInt("prn", 8))
                .setNumberOfRetries(2)
                .setZip(Uri.fromFile(f));
            // „bootloader”: paczka SoftDevice + bootloader (OTAFIX); domyślnie sama aplikacja
            ini.setScope("bootloader".equals(call.getString("kind")) ? DfuServiceInitiator.SCOPE_SYSTEM_COMPONENTS : DfuServiceInitiator.SCOPE_APPLICATION);
            controller = ini.start(getContext(), DfuService.class);
            call.resolve();
        } catch (Exception e) {
            controller = null;
            call.reject("nie udało się rozpocząć aktualizacji: " + e.getMessage());
        }
    }

    @PluginMethod
    public void abort(PluginCall call) {
        JSObject r = new JSObject();
        final DfuServiceController c = controller;
        if (c != null) {
            c.abort(); r.put("aborted", true);
            // gdy biblioteka po przerwaniu nie zgłosi już zakończenia, po 5 s zwalniamy wtyczkę — inaczej „Wznów” odbijałby się od „aktualizacja już trwa”
            new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(() -> { if (controller == c) controller = null; }, 5000);
        } else r.put("aborted", false);
        call.resolve(r);
    }
}
