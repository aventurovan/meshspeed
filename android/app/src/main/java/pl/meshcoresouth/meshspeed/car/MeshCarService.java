package pl.meshcoresouth.meshspeed.car;

import android.content.Intent;
import androidx.annotation.NonNull;
import androidx.car.app.CarAppService;
import androidx.car.app.Screen;
import androidx.car.app.Session;
import androidx.car.app.validation.HostValidator;

/** Android Auto: wejście do aplikacji w aucie (kategoria „punkty na mapie”). */
public class MeshCarService extends CarAppService {
    @NonNull @Override
    public HostValidator createHostValidator() {
        // aplikacja spoza Sklepu Play (APK) — przyjmujemy każdego hosta Android Auto
        return HostValidator.ALLOW_ALL_HOSTS_VALIDATOR;
    }

    @NonNull @Override
    public Session onCreateSession() {
        return new Session() {
            @NonNull @Override
            public Screen onCreateScreen(@NonNull Intent intent) { return new MainScreen(getCarContext()); }
        };
    }
}
