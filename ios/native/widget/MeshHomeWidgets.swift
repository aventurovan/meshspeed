import SwiftUI
import WidgetKit

/* ---------- mały i średni: radio ---------- */
struct MeshRadioView: View {
    @Environment(\.widgetFamily) var family
    let entry: MeshEntry

    var body: some View {
        Group {
            if let s = entry.snap {
                if family == .systemSmall { small(s) } else { medium(s) }
            } else { NoData() }
        }
        .meshBackground()
        .widgetURL(URL(string: "meshspeed://pulpit"))
    }

    func rings(_ s: MeshSnap, _ size: CGFloat) -> (MeshRing, MeshRing) {
        let live = isLive(s, entry.date)
        let b = s.battInt
        return (MeshRing(pct: b < 0 ? 0 : Double(b) / 100, color: MS.green, value: b < 0 ? "—" : "\(b)", percent: b >= 0, size: size),
                MeshRing(pct: live ? min(1, Double(s.nearInt) / 8) : 0, color: MS.blue, value: live ? "\(s.nearInt)" : "—", size: size))
    }

    func status(_ s: MeshSnap) -> some View {
        let live = isLive(s, entry.date)
        return Text(live ? "● połączono" : "○ rozłączono").font(.system(size: 11, weight: .medium)).foregroundColor(live ? MS.green : MS.muted)
    }

    func small(_ s: MeshSnap) -> some View {
        let r = rings(s, 52)
        return VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 6) { MeshLogo(); Text("MeshSpeed").font(.system(size: 12, weight: .semibold)).foregroundColor(MS.muted).lineLimit(1) }
            Spacer(minLength: 0)
            HStack(spacing: 0) {
                VStack(spacing: 3) { r.0; Text("bateria").font(.system(size: 11)).foregroundColor(MS.muted) }.frame(maxWidth: .infinity)
                VStack(spacing: 3) { r.1; Text("zasięg").font(.system(size: 11)).foregroundColor(MS.muted) }.frame(maxWidth: .infinity)
            }
            Spacer(minLength: 0)
            status(s)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    func medium(_ s: MeshSnap) -> some View {
        let r = rings(s, 56)
        return VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 6) {
                MeshLogo()
                Text(s.radioName).font(.system(size: 14, weight: .semibold)).foregroundColor(MS.text).lineLimit(1)
                Spacer(minLength: 4)
                status(s)
            }
            HStack(alignment: .center, spacing: 12) {
                r.0
                r.1
                VStack(alignment: .leading, spacing: 3) {
                    Text(unreadText(s.unreadInt)).font(.system(size: 15, weight: .semibold)).foregroundColor(MS.text).lineLimit(1)
                    if !s.lastLine.isEmpty { Text(s.lastLine).font(.system(size: 12)).foregroundColor(MS.muted).lineLimit(1) }
                    if let a = s.adv, !a.isEmpty { Text("advert: \(a)").font(.system(size: 11, design: .monospaced)).foregroundColor(MS.muted).lineLimit(1) }
                }
                Spacer(minLength: 0)
            }
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}

struct MeshRadioWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "MeshRadio", provider: MeshProvider()) { MeshRadioView(entry: $0) }
            .configurationDisplayName("MeshSpeed — radio")
            .description("Bateria radia, węzły w zasięgu i nowe wiadomości.")
            .supportedFamilies([.systemSmall, .systemMedium])
    }
}

/* ---------- duży: rozmowy ---------- */
struct MeshConvsView: View {
    let entry: MeshEntry
    var body: some View {
        Group {
            if let s = entry.snap { content(s) } else { NoData() }
        }
        .meshBackground()
        .widgetURL(URL(string: "meshspeed://czaty"))
    }

    func link(_ c: MeshConv) -> URL? {
        let k = (c.key ?? "").addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? ""
        return URL(string: k.isEmpty ? "meshspeed://czaty" : "meshspeed://conv/\(k)")
    }

    func content(_ s: MeshSnap) -> some View {
        let live = isLive(s, entry.date)
        let b = s.battInt
        let head = (b >= 0 ? "bateria \(b)%" : "") + (b >= 0 ? " · " : "") + (live ? "\(s.nearInt) w zasięgu" : "rozłączono")
        let convs = Array((s.convs ?? []).prefix(4))
        return VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 6) {
                MeshLogo()
                Text("Rozmowy").font(.system(size: 14, weight: .semibold)).foregroundColor(MS.text)
                Spacer(minLength: 4)
                Text(head).font(.system(size: 11)).foregroundColor(MS.muted).lineLimit(1)
            }
            .padding(.bottom, 6)
            if convs.isEmpty {
                Spacer()
                Text("Brak rozmów").font(.system(size: 13)).foregroundColor(MS.muted).frame(maxWidth: .infinity)
                Spacer()
            } else {
                ForEach(Array(convs.enumerated()), id: \.offset) { i, c in
                    if i > 0 { Rectangle().fill(MS.track).frame(height: 1) }
                    Link(destination: link(c) ?? URL(string: "meshspeed://czaty")!) { row(c) }
                        .frame(maxHeight: .infinity)
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    func row(_ c: MeshConv) -> some View {
        let title = c.title ?? ""
        let u = Int((c.unread ?? 0).rounded())
        return HStack(spacing: 10) {
            RoundedRectangle(cornerRadius: 10, style: .continuous).fill(MS.chip).frame(width: 34, height: 34)
                .overlay(Text(c.kind == "ch" ? "#" : String(title.prefix(1)).uppercased()).font(.system(size: 15, weight: .bold)).foregroundColor(MS.green))
            VStack(alignment: .leading, spacing: 1) {
                Text(title).font(.system(size: 14, weight: .semibold)).foregroundColor(MS.text).lineLimit(1)
                Text(c.text ?? "").font(.system(size: 12)).foregroundColor(MS.muted).lineLimit(1)
            }
            Spacer(minLength: 4)
            VStack(alignment: .trailing, spacing: 3) {
                Text(c.time ?? "").font(.system(size: 11)).foregroundColor(MS.muted)
                if u > 0 {
                    Text("\(u)").font(.system(size: 11, weight: .bold)).foregroundColor(MS.onGlass)
                        .padding(.horizontal, 5).frame(minWidth: 18, minHeight: 18).background(Capsule().fill(MS.orangeGlass).overlay(Capsule().strokeBorder(MS.accent.opacity(0.42), lineWidth: 1))).widgetAccentable()
                }
            }
        }
    }
}

struct MeshConvsWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "MeshConvs", provider: MeshProvider()) { MeshConvsView(entry: $0) }
            .configurationDisplayName("MeshSpeed — rozmowy")
            .description("Ostatnie rozmowy i nieprzeczytane wiadomości.")
            .supportedFamilies([.systemLarge])
    }
}

/* ---------- ekran blokady ---------- */
struct BatteryAccessoryView: View {
    let entry: MeshEntry
    var body: some View {
        let b = entry.snap?.battInt ?? -1
        Gauge(value: Double(max(0, b)), in: 0...100) {
            Image(systemName: "battery.75")
        } currentValueLabel: {
            Text(b < 0 ? "—" : "\(b)")
        }
        .gaugeStyle(.accessoryCircular)
        .accessoryBackground()
        .widgetURL(URL(string: "meshspeed://pulpit"))
    }
}
struct MeshBatteryAccessory: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "MeshBattery", provider: MeshProvider()) { BatteryAccessoryView(entry: $0) }
            .configurationDisplayName("Bateria radia")
            .description("Bateria radia MeshCore.")
            .supportedFamilies([.accessoryCircular])
    }
}

struct RangeAccessoryView: View {
    let entry: MeshEntry
    var body: some View {
        let live = entry.snap.map { isLive($0, entry.date) } ?? false
        let n = live ? (entry.snap?.nearInt ?? 0) : 0
        Gauge(value: Double(min(n, 8)), in: 0...8) {
            Image(systemName: "antenna.radiowaves.left.and.right")
        } currentValueLabel: {
            Text(live ? "\(n)" : "—")
        }
        .gaugeStyle(.accessoryCircular)
        .accessoryBackground()
        .widgetURL(URL(string: "meshspeed://pulpit"))
    }
}
struct MeshRangeAccessory: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "MeshRange", provider: MeshProvider()) { RangeAccessoryView(entry: $0) }
            .configurationDisplayName("W zasięgu")
            .description("Węzły słyszane bezpośrednio.")
            .supportedFamilies([.accessoryCircular])
    }
}

struct MessagesAccessoryView: View {
    @Environment(\.widgetFamily) var family
    let entry: MeshEntry
    var body: some View {
        let s = entry.snap
        let n = s?.unreadInt ?? 0
        Group {
            if family == .accessoryInline {
                Text(n > 0 ? "MeshSpeed: \(n) nowych" : "MeshSpeed: brak nowych")
            } else {
                VStack(alignment: .leading, spacing: 1) {
                    HStack(spacing: 4) {
                        Image(systemName: "bubble.left.fill")
                        Text(n > 0 ? "\(n) nowych" : "Brak nowych").font(.headline).widgetAccentable()
                    }
                    Text(s?.lastLine ?? "").font(.caption).lineLimit(2)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .accessoryBackground()
        .widgetURL(URL(string: "meshspeed://czaty"))
    }
}
struct MeshMessagesAccessory: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "MeshMessages", provider: MeshProvider()) { MessagesAccessoryView(entry: $0) }
            .configurationDisplayName("Wiadomości MeshSpeed")
            .description("Nowe wiadomości i ostatnia rozmowa.")
            .supportedFamilies([.accessoryRectangular, .accessoryInline])
    }
}
