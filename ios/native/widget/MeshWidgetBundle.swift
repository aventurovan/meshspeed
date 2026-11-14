import WidgetKit
import SwiftUI

@main
struct MeshWidgetBundle: WidgetBundle {
    var body: some Widget {
        MeshLiveActivity()
        MeshRadioWidget()
        MeshConvsWidget()
        MeshBatteryAccessory()
        MeshRangeAccessory()
        MeshMessagesAccessory()
    }
}
