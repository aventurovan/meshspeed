import ActivityKit
import WidgetKit
import SwiftUI

/// Karta „połączony z radiem”: ekran blokady i Dynamic Island
struct MeshLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: MeshAttributes.self) { context in
            LiveRoot(st: context.state)
                .activityBackgroundTint(MS.bg.opacity(0.78))
                .activitySystemActionForegroundColor(MS.text)
                .widgetURL(URL(string: context.state.map != nil ? "meshspeed://mapper" : context.state.unread > 0 ? "meshspeed://czaty" : "meshspeed://pulpit"))
        } dynamicIsland: { context in
            let st = context.state
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    HStack(spacing: 6) {
                        MeshLogo(size: 22)
                        VStack(alignment: .leading, spacing: 0) {
                            Text(st.name).font(.system(size: 14, weight: .semibold)).foregroundColor(MS.text).lineLimit(1)
                            Text(st.connected ? (st.model.isEmpty ? "połączono" : st.model) : "rozłączono").font(.system(size: 11)).foregroundColor(st.connected ? MS.muted : MS.accent).lineLimit(1)
                        }
                    }
                    .padding(.leading, 4)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    VStack(alignment: .trailing, spacing: 0) {
                        Text(st.batt >= 0 ? "\(st.batt)%" : "—").font(.system(size: 15, weight: .bold)).foregroundColor(MS.green)
                        Text("\(st.near) w zasięgu").font(.system(size: 11)).foregroundColor(MS.blue)
                    }
                    .padding(.trailing, 4)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    if st.map != nil {
                        MapperBody(st: st, compact: true).padding(.horizontal, 4)
                    } else {
                    VStack(alignment: .leading, spacing: 8) {
                        if !st.lastLine.isEmpty {
                            Text(st.lastLine).font(.system(size: 13)).foregroundColor(MS.text).lineLimit(1)
                        }
                        HStack(spacing: 8) {
                            Link(destination: URL(string: "meshspeed://czaty")!) {
                                Label(st.unread > 0 ? "Czaty (\(st.unread))" : "Czaty", systemImage: "bubble.left.fill")
                                    .font(.system(size: 13, weight: .semibold)).foregroundColor(MS.text)
                                    .frame(maxWidth: .infinity, minHeight: 34).background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(MS.chip))
                            }
                            Link(destination: URL(string: "meshspeed://discovery")!) {
                                Label("Discovery", systemImage: "dot.radiowaves.up.forward")
                                    .font(.system(size: 13, weight: .semibold)).foregroundColor(MS.onGlass)
                                    .frame(maxWidth: .infinity, minHeight: 34).background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(MS.orangeGlass))
                            }
                        }
                    }
                    .padding(.horizontal, 4)
                    }
                }
            } compactLeading: {
                MeshLogo(size: 20)
            } compactTrailing: {
                if st.map == "run" {
                    HStack(spacing: 4) {
                        Circle().fill(MS.red).frame(width: 6, height: 6)
                        Text("\(st.mPings ?? 0)").font(.system(size: 14, weight: .semibold)).foregroundColor(MS.text)
                        if let s = st.mSnr, !s.isEmpty { Text(s).font(.system(size: 13, weight: .semibold, design: .monospaced)).foregroundColor(MS.green) }
                    }
                } else {
                HStack(spacing: 4) {
                    Circle().fill(st.connected ? MS.green : MS.muted).frame(width: 6, height: 6)
                    Text(st.unread > 0 ? "\(st.unread)" : (st.batt >= 0 ? "\(st.batt)%" : "")).font(.system(size: 14, weight: .semibold)).foregroundColor(st.unread > 0 ? MS.accent : MS.text)
                }
                }
            } minimal: {
                if st.unread > 0 {
                    Text("\(st.unread)").font(.system(size: 13, weight: .bold)).foregroundColor(MS.accent)
                } else {
                    Image(systemName: "antenna.radiowaves.left.and.right").foregroundColor(MS.accent)
                }
            }
            .widgetURL(URL(string: st.map != nil ? "meshspeed://mapper" : st.unread > 0 ? "meshspeed://czaty" : "meshspeed://pulpit"))
            .keylineTint(MS.accent)
        }
        .watchSmallIfAvailable()
    }
}

extension WidgetConfiguration {
    /// Apple Watch (watchOS 11): własny mały widok karty w Smart Stacku; starsze systemy — bez zmian
    func watchSmallIfAvailable() -> some WidgetConfiguration {
        if #available(iOSApplicationExtension 18.0, *) {
            return self.supplementalActivityFamilies([.small])
        } else {
            return self
        }
    }
}

/// treść karty: na iPhonie Mapper albo „połączony z radiem”; na Apple Watch (rodzina .small) mniejszy układ
struct LiveRoot: View {
    let st: MeshAttributes.ContentState
    var body: some View {
        if #available(iOSApplicationExtension 18.0, *) {
            FamilyRoot(st: st)
        } else {
            PhoneRoot(st: st)
        }
    }
}
struct PhoneRoot: View {
    let st: MeshAttributes.ContentState
    var body: some View {
        if st.map != nil { MapperBody(st: st, compact: false).padding(14) } else { LockCard(st: st) }
    }
}
@available(iOSApplicationExtension 18.0, *)
struct FamilyRoot: View {
    let st: MeshAttributes.ContentState
    @Environment(\.activityFamily) var family
    var body: some View {
        if family == .small {
            if st.map != nil { MapperBody(st: st, compact: true).padding(10) } else { WatchConn(st: st) }
        } else {
            PhoneRoot(st: st)
        }
    }
}

/// „połączony z radiem” na zegarku
struct WatchConn: View {
    let st: MeshAttributes.ContentState
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 5) {
                Text(st.name).font(.system(size: 14, weight: .semibold)).foregroundColor(MS.text).lineLimit(1)
                Circle().fill(st.connected ? MS.green : MS.muted).frame(width: 6, height: 6)
            }
            HStack(spacing: 10) {
                Text(st.batt >= 0 ? "\(st.batt)%" : "—").font(.system(size: 18, weight: .bold)).foregroundColor(MS.green)
                Text("\(st.near) w zas.").font(.system(size: 13, weight: .semibold)).foregroundColor(MS.blue)
                Text("\(st.unread) nowe").font(.system(size: 13, weight: .semibold)).foregroundColor(st.unread > 0 ? MS.accent : MS.text)
            }
            if !st.lastLine.isEmpty { Text(st.lastLine).font(.system(size: 12)).foregroundColor(MS.text).lineLimit(2) }
        }
        .padding(10)
    }
}

/// Mapper: stan „gotowy” (podsumowanie ostatniej sesji + Start) albo „mapowanie” (liczby, ostatni ping, czas + Stop)
struct MapperBody: View {
    let st: MeshAttributes.ContentState
    let compact: Bool
    var running: Bool { st.map == "run" }
    var body: some View {
        VStack(alignment: .leading, spacing: compact ? 6 : 10) {
            HStack(spacing: 6) {
                if !compact { MeshLogo(size: 24) }
                Text("Mapper").font(.system(size: compact ? 13 : 15, weight: .semibold)).foregroundColor(MS.text)
                Circle().fill(running ? (st.mPaused == true ? MS.amber : MS.red) : MS.green).frame(width: 7, height: 7)
                Text(running ? (st.mPaused == true ? "pauza" : "mapowanie") : "gotowy").font(.system(size: compact ? 12 : 13)).foregroundColor(running ? (st.mPaused == true ? MS.amber : MS.red) : MS.green).lineLimit(1)
                Spacer(minLength: 2)
                if running, let s = st.mSince, s > 0 {
                    Text(Date(timeIntervalSince1970: s / 1000), style: .timer).font(.system(size: 12, weight: .medium, design: .monospaced)).foregroundColor(MS.muted)
                        .multilineTextAlignment(.trailing).frame(maxWidth: 64, alignment: .trailing)
                }
            }
            if running {
                HStack(spacing: 0) {
                    num("\(st.mPings ?? 0)", "pingów", MS.text)
                    num("\(st.mOk ?? 0)", compact ? "odp." : "z odpowiedzią", MS.green)
                    num("\(st.mReps ?? 0)", compact ? "RPT" : "repeatery", MS.text)
                }
                if let l = st.mLast, !l.isEmpty {
                    HStack(spacing: 6) {
                        if !compact { Text("Ostatni ping").font(.system(size: 12)).foregroundColor(MS.muted) }
                        Text(l).font(.system(size: 12, weight: .semibold)).foregroundColor(MS.text).lineLimit(1)
                        Spacer(minLength: 2)
                        if let s = st.mSnr, !s.isEmpty { Text(s).font(.system(size: 12, weight: .semibold, design: .monospaced)).foregroundColor(MS.green) }
                    }
                }
                MapperButton(action: "stop", title: "Stop", fill: MS.red, fg: .white, h: compact ? 32 : 40)
            } else {
                if let s = st.mSummary, !s.isEmpty { Text(s).font(.system(size: 12)).foregroundColor(MS.muted).lineLimit(compact ? 3 : 2) }
                MapperButton(action: "start", title: "Start mapowania", fill: MS.accent, fg: Color(red: 0.1, green: 0.06, blue: 0.01), h: compact ? 32 : 40)
            }
        }
    }
    func num(_ v: String, _ l: String, _ c: Color) -> some View {
        VStack(spacing: 0) {
            Text(v).font(.system(size: compact ? 17 : 21, weight: .bold)).foregroundColor(c)
            Text(l).font(.system(size: 10)).foregroundColor(MS.muted).lineLimit(1)
        }
        .frame(maxWidth: .infinity)
    }
}

/// przycisk Start / Stop: od iOS 17 działa bez otwierania aplikacji (App Intent), wcześniej otwiera aplikację
struct MapperButton: View {
    let action: String, title: String, fill: Color, fg: Color, h: CGFloat
    var label: some View {
        Text(title).font(.system(size: 14, weight: .bold)).foregroundColor(fg)
            .frame(maxWidth: .infinity, minHeight: h).background(RoundedRectangle(cornerRadius: h / 2, style: .continuous).fill(fill))
    }
    var body: some View {
        if #available(iOSApplicationExtension 17.0, *) {
            Button(intent: MapperIntent(action: action)) { label }.buttonStyle(.plain)
        } else {
            Link(destination: URL(string: action == "start" ? "meshspeed://mapperStart" : "meshspeed://mapperStop")!) { label }
        }
    }
}

struct LockCard: View {
    let st: MeshAttributes.ContentState
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                MeshLogo(size: 26)
                VStack(alignment: .leading, spacing: 0) {
                    Text(st.name).font(.system(size: 15, weight: .semibold)).foregroundColor(MS.text).lineLimit(1)
                    if !st.model.isEmpty { Text(st.model).font(.system(size: 11)).foregroundColor(MS.muted).lineLimit(1) }
                }
                Spacer(minLength: 4)
                Text(st.connected ? "● połączono" : "○ rozłączono").font(.system(size: 12, weight: .medium)).foregroundColor(st.connected ? MS.green : MS.muted)
            }
            HStack(alignment: .top, spacing: 0) {
                stat(st.batt >= 0 ? "\(st.batt)%" : "—", st.volt.isEmpty ? "bateria" : "bateria · \(st.volt)", MS.green)
                stat(st.connected ? "\(st.near)" : "—", "w zasięgu", MS.blue)
                stat("\(st.unread)", "nowe wiadomości", st.unread > 0 ? MS.accent : MS.text)
            }
            if !st.lastLine.isEmpty {
                HStack(spacing: 6) {
                    Image(systemName: "bubble.left.fill").font(.system(size: 11)).foregroundColor(MS.muted)
                    Text(st.lastLine).font(.system(size: 13)).foregroundColor(MS.text).lineLimit(1)
                }
            }
        }
        .padding(14)
    }

    func stat(_ v: String, _ l: String, _ c: Color) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(v).font(.system(size: 20, weight: .bold)).foregroundColor(c)
            Text(l).font(.system(size: 11)).foregroundColor(MS.muted).lineLimit(1)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
