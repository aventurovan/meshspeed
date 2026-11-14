package pl.meshcoresouth.meshspeed;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;

/** Widżet MeshSpeed na ekranie głównym — rysowanie w {@link WidgetState}. */
public class WidgetMedium extends AppWidgetProvider {
    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        for (int id : ids) m.updateAppWidget(id, WidgetState.render(c, WidgetMedium.class));
    }
}
