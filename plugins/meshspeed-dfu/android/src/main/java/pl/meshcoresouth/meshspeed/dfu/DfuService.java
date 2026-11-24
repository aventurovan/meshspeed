package pl.meshcoresouth.meshspeed.dfu;

import android.app.Activity;
import no.nordicsemi.android.dfu.DfuBaseService;

public class DfuService extends DfuBaseService {
    @Override
    protected Class<? extends Activity> getNotificationTarget() {
        // powiadomienia i tryb pierwszoplanowy są wyłączone (setDisableNotification / setForeground(false)) —
        // biblioteka akceptuje tu null
        return null;
    }
}
