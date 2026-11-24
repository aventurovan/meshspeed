package pl.meshcoresouth.meshspeed.dfu;

import android.app.Activity;
import com.getcapacitor.BridgeActivity;
import no.nordicsemi.android.dfu.DfuBaseService;

public class DfuService extends DfuBaseService {
    @Override
    protected Class<? extends Activity> getNotificationTarget() {
        // powiadomienia są wyłączone (setDisableNotification), ale metoda musi coś zwrócić
        return BridgeActivity.class;
    }
}
