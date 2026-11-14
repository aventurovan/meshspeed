import SwiftUI
import WidgetKit

enum MS {
    static let bg = Color(red: 0.110, green: 0.157, blue: 0.137)      // #1C2823
    static let island = Color(red: 0.086, green: 0.122, blue: 0.106)
    static let text = Color(red: 0.941, green: 0.953, blue: 0.945)    // #F0F3F1
    static let muted = Color(red: 0.663, green: 0.722, blue: 0.690)   // #A9B8B0
    static let green = Color(red: 0.435, green: 0.827, blue: 0.643)   // #6FD3A4
    static let blue = Color(red: 0.424, green: 0.714, blue: 1.0)      // #6CB6FF
    static let track = Color(red: 0.165, green: 0.227, blue: 0.200)   // #2A3A33
    static let accent = Color(red: 1.0, green: 0.624, blue: 0.263)    // #FF9F43
    static let chip = Color(red: 0.149, green: 0.208, blue: 0.180)
}

/// logo MeshSpeed: pomarańczowy kwadrat z anteną
struct MeshLogo: View {
    var size: CGFloat = 20
    var body: some View {
        RoundedRectangle(cornerRadius: size * 0.28, style: .continuous).fill(MS.accent)
            .frame(width: size, height: size)
            .overlay(Image(systemName: "antenna.radiowaves.left.and.right").font(.system(size: size * 0.52, weight: .bold)).foregroundColor(Color(red: 0.1, green: 0.06, blue: 0.01)))
    }
}

/// pierścień jak na Pulpicie aplikacji
struct MeshRing: View {
    var pct: Double
    var color: Color
    var value: String
    var percent: Bool = false
    var size: CGFloat = 50
    var body: some View {
        ZStack {
            Circle().stroke(MS.track, lineWidth: size * 0.1)
            Circle().trim(from: 0, to: max(0, min(1, pct)))
                .stroke(color, style: StrokeStyle(lineWidth: size * 0.1, lineCap: .round))
                .rotationEffect(.degrees(-90))
            HStack(alignment: .firstTextBaseline, spacing: 1) {
                Text(value).font(.system(size: size * (value.count > 2 ? 0.27 : 0.32), weight: .bold)).foregroundColor(MS.text)
                if percent { Text("%").font(.system(size: size * 0.16, weight: .semibold)).foregroundColor(MS.muted) }
            }
        }
        .padding(size * 0.05)
        .frame(width: size, height: size)
    }
}

extension View {
    /// tło widżetu (iOS 17: containerBackground, iOS 16: zwykłe tło z marginesem)
    @ViewBuilder func meshBackground(_ c: Color = MS.bg) -> some View {
        if #available(iOSApplicationExtension 17.0, *) {
            self.containerBackground(c, for: .widget)
        } else {
            self.padding(14).frame(maxWidth: .infinity, maxHeight: .infinity).background(c)
        }
    }
    @ViewBuilder func accessoryBackground() -> some View {
        if #available(iOSApplicationExtension 17.0, *) {
            self.containerBackground(.clear, for: .widget)
        } else {
            self
        }
    }
}

/* ---------- dane dla widżetów ---------- */
struct MeshEntry: TimelineEntry {
    let date: Date
    let snap: MeshSnap?
}

struct MeshProvider: TimelineProvider {
    func placeholder(in context: Context) -> MeshEntry { MeshEntry(date: Date(), snap: .sample) }
    func getSnapshot(in context: Context, completion: @escaping (MeshEntry) -> Void) {
        completion(MeshEntry(date: Date(), snap: context.isPreview ? (MeshShared.load() ?? .sample) : MeshShared.load()))
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<MeshEntry>) -> Void) {
        let now = Date()
        let e = MeshEntry(date: now, snap: MeshShared.load())
        // po 10 min bez nowych danych widżet pokaże „rozłączono”
        completion(Timeline(entries: [e, MeshEntry(date: now.addingTimeInterval(601), snap: e.snap)], policy: .after(now.addingTimeInterval(1800))))
    }
}

struct NoData: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) { MeshLogo(); Text("MeshSpeed").font(.system(size: 13, weight: .semibold)).foregroundColor(MS.muted) }
            Spacer(minLength: 0)
            Text("Otwórz MeshSpeed i połącz radio").font(.system(size: 13, weight: .medium)).foregroundColor(MS.text)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}

func isLive(_ s: MeshSnap, _ date: Date) -> Bool {
    (s.connected ?? false) && date.timeIntervalSince1970 * 1000 - (s.ts ?? 0) < 600_000
}
