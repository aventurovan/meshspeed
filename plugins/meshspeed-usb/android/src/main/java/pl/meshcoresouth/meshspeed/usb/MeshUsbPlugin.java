package pl.meshcoresouth.meshspeed.usb;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.hardware.usb.UsbConstants;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbDeviceConnection;
import android.hardware.usb.UsbManager;
import android.os.Build;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.hoho.android.usbserial.driver.CdcAcmSerialDriver;
import com.hoho.android.usbserial.driver.UsbSerialDriver;
import com.hoho.android.usbserial.driver.UsbSerialPort;
import com.hoho.android.usbserial.driver.UsbSerialProber;
import com.hoho.android.usbserial.util.SerialInputOutputManager;

/**
 * Port szeregowy USB na Androidzie (kabel OTG): wgrywanie firmware jak we flasherze na stronie.
 * JS: MeshUsb.list() → { devices: [{ id, vid, pid, name, driver }] }; open({ id, baud }); write({ data (base64) });
 * setSignals({ dtr, rts }); setBaud({ baud }); close(). Zdarzenia: „data” { data (base64) }, „closed” { message }.
 * Jeden otwarty port naraz.
 */
@CapacitorPlugin(name = "MeshUsb")
public class MeshUsbPlugin extends Plugin implements SerialInputOutputManager.Listener {
    private static final String ACTION = "pl.meshcoresouth.meshspeed.USB_PERMISSION";
    private UsbSerialPort port;
    private UsbDeviceConnection connection;
    private SerialInputOutputManager io;
    private PluginCall pending;
    private int pendingId, pendingBaud;
    private boolean receiverOn;

    private UsbManager manager() { return (UsbManager) getContext().getSystemService(Context.USB_SERVICE); }

    /** sterownik dla urządzenia: znane układy z biblioteki, a dla pozostałych — zwykły CDC-ACM, jeśli ma interfejs danych */
    private UsbSerialDriver driverFor(UsbDevice d) {
        UsbSerialDriver drv = UsbSerialProber.getDefaultProber().probeDevice(d);
        if (drv != null) return drv;
        for (int i = 0; i < d.getInterfaceCount(); i++) {
            int c = d.getInterface(i).getInterfaceClass();
            if (c == UsbConstants.USB_CLASS_CDC_DATA || c == UsbConstants.USB_CLASS_COMM) return new CdcAcmSerialDriver(d);
        }
        return null;
    }

    @PluginMethod
    public void list(PluginCall call) {
        JSArray out = new JSArray();
        try {
            for (UsbDevice d : manager().getDeviceList().values()) {
                UsbSerialDriver drv = driverFor(d);
                if (drv == null) continue;
                JSObject o = new JSObject();
                o.put("id", d.getDeviceId());
                o.put("vid", d.getVendorId());
                o.put("pid", d.getProductId());
                o.put("name", d.getProductName() != null ? d.getProductName() : "");
                o.put("driver", drv.getClass().getSimpleName().replace("SerialDriver", ""));
                out.put(o);
            }
        } catch (Exception e) { call.reject("USB: " + e.getMessage()); return; }
        JSObject r = new JSObject();
        r.put("devices", out);
        call.resolve(r);
    }

    private UsbDevice find(int id) {
        for (UsbDevice d : manager().getDeviceList().values()) if (d.getDeviceId() == id) return d;
        return null;
    }

    private final BroadcastReceiver receiver = new BroadcastReceiver() {
        @Override public void onReceive(Context c, Intent intent) {
            if (!ACTION.equals(intent.getAction())) return;
            PluginCall call = pending; pending = null;
            if (call == null) return;
            UsbDevice d = find(pendingId);
            if (d != null && manager().hasPermission(d)) doOpen(call, d, pendingBaud);
            else call.reject("brak zgody na dostęp do urządzenia USB");
        }
    };

    @PluginMethod
    public void open(PluginCall call) {
        Integer id = call.getInt("id");
        int baud = call.getInt("baud", 115200);
        if (id == null) { call.reject("brak urządzenia"); return; }
        UsbDevice d = find(id);
        if (d == null) { call.reject("urządzenie USB odłączone"); return; }
        closeQuiet();
        if (manager().hasPermission(d)) { doOpen(call, d, baud); return; }
        try {
            if (!receiverOn) {
                IntentFilter f = new IntentFilter(ACTION);
                if (Build.VERSION.SDK_INT >= 33) getContext().registerReceiver(receiver, f, Context.RECEIVER_NOT_EXPORTED);
                else getContext().registerReceiver(receiver, f);
                receiverOn = true;
            }
            pending = call; pendingId = id; pendingBaud = baud;
            int flags = Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0;
            Intent i = new Intent(ACTION).setPackage(getContext().getPackageName());
            manager().requestPermission(d, PendingIntent.getBroadcast(getContext(), 0, i, flags));
        } catch (Exception e) { pending = null; call.reject("USB: " + e.getMessage()); }
    }

    private void doOpen(PluginCall call, UsbDevice d, int baud) {
        try {
            UsbSerialDriver drv = driverFor(d);
            if (drv == null || drv.getPorts().isEmpty()) { call.reject("to urządzenie nie ma portu szeregowego"); return; }
            connection = manager().openDevice(d);
            if (connection == null) { call.reject("nie udało się otworzyć urządzenia USB"); return; }
            port = drv.getPorts().get(0);
            port.open(connection);
            port.setParameters(baud, 8, UsbSerialPort.STOPBITS_1, UsbSerialPort.PARITY_NONE);
            io = new SerialInputOutputManager(port, this);
            io.start();
            call.resolve();
        } catch (Exception e) {
            closeQuiet();
            call.reject("nie udało się otworzyć portu: " + e.getMessage());
        }
    }

    @PluginMethod
    public void write(PluginCall call) {
        String b64 = call.getString("data");
        if (port == null || b64 == null) { call.reject("port zamknięty"); return; }
        try {
            port.write(Base64.decode(b64, Base64.DEFAULT), 5000);
            call.resolve();
        } catch (Exception e) { call.reject("zapis nie powiódł się: " + e.getMessage()); }
    }

    @PluginMethod
    public void setSignals(PluginCall call) {
        if (port == null) { call.reject("port zamknięty"); return; }
        try {
            Boolean dtr = call.getBoolean("dtr"), rts = call.getBoolean("rts");
            if (dtr != null) port.setDTR(dtr);
            if (rts != null) port.setRTS(rts);
            call.resolve();
        } catch (Exception e) { call.reject("linie sterujące: " + e.getMessage()); }
    }

    @PluginMethod
    public void setBaud(PluginCall call) {
        if (port == null) { call.reject("port zamknięty"); return; }
        try {
            port.setParameters(call.getInt("baud", 115200), 8, UsbSerialPort.STOPBITS_1, UsbSerialPort.PARITY_NONE);
            call.resolve();
        } catch (Exception e) { call.reject("prędkość portu: " + e.getMessage()); }
    }

    @PluginMethod
    public void close(PluginCall call) { closeQuiet(); call.resolve(); }

    private void closeQuiet() {
        SerialInputOutputManager m = io; io = null;
        if (m != null) { try { m.setListener(null); m.stop(); } catch (Exception ignored) { } }
        UsbSerialPort p = port; port = null;
        if (p != null) { try { p.close(); } catch (Exception ignored) { } }
        UsbDeviceConnection c = connection; connection = null;
        if (c != null) { try { c.close(); } catch (Exception ignored) { } }
    }

    @Override
    public void onNewData(byte[] data) {
        JSObject o = new JSObject();
        o.put("data", Base64.encodeToString(data, Base64.NO_WRAP));
        notifyListeners("data", o);
    }

    @Override
    public void onRunError(Exception e) {
        JSObject o = new JSObject();
        o.put("message", e.getMessage() != null ? e.getMessage() : "urządzenie odłączone");
        notifyListeners("closed", o);
        closeQuiet();
    }

    @Override
    protected void handleOnDestroy() {
        closeQuiet();
        if (receiverOn) { try { getContext().unregisterReceiver(receiver); } catch (Exception ignored) { } receiverOn = false; }
    }
}
