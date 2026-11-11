package pl.meshcoresouth.meshspeed;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.RemoteInput;
import org.json.JSONObject;

/** Odpowiedź i „przeczytane” z powiadomienia (telefon lub Android Auto) → do aplikacji (JS), która wysyła przez radio. */
public class MessageReceiver extends BroadcastReceiver {
    static final String REPLY = "pl.meshcoresouth.meshspeed.REPLY", READ = "pl.meshcoresouth.meshspeed.READ", KEY_TEXT = "reply_text";

    @Override public void onReceive(Context c, Intent i) {
        String conv = i.getStringExtra("conv");
        if (conv == null) return;
        try {
            JSONObject d = new JSONObject().put("conv", conv);
            if (REPLY.equals(i.getAction())) {
                Bundle r = RemoteInput.getResultsFromIntent(i);
                CharSequence text = r == null ? null : r.getCharSequence(KEY_TEXT);
                if (text == null || text.length() == 0) return;
                d.put("text", text.toString());
                MeshCarPlugin.emit("reply", d);
            } else if (READ.equals(i.getAction())) {
                MeshCarPlugin.emit("read", d);
                NotificationManagerCompat.from(c).cancel(conv.hashCode());
            }
        } catch (Exception ignored) {}
    }
}
