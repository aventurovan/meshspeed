import ActivityKit
import WidgetKit
import SwiftUI

/// Karta „połączony z radiem”: ekran blokady i Dynamic Island
struct MeshLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: MeshAttributes.self) { context in
            LockCard(st: context.state)
                .activityBackgroundTint(MS.bg)
                .activitySystemActionForegroundColor(MS.text)
                .widgetURL(URL(string: context.state.unread > 0 ? "meshspeed://czaty" : "meshspeed://pulpit"))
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
                                    .font(.system(size: 13, weight: .semibold)).foregroundColor(Color(red: 0.1, green: 0.06, blue: 0.01))
                                    .frame(maxWidth: .infinity, minHeight: 34).background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(MS.accent))
                            }
                        }
                    }
                    .padding(.horizontal, 4)
                }
            } compactLeading: {
                MeshLogo(size: 20)
            } compactTrailing: {
                HStack(spacing: 4) {
                    Circle().fill(st.connected ? MS.green : MS.muted).frame(width: 6, height: 6)
                    Text(st.unread > 0 ? "\(st.unread)" : (st.batt >= 0 ? "\(st.batt)%" : "")).font(.system(size: 14, weight: .semibold)).foregroundColor(st.unread > 0 ? MS.accent : MS.text)
                }
            } minimal: {
                if st.unread > 0 {
                    Text("\(st.unread)").font(.system(size: 13, weight: .bold)).foregroundColor(MS.accent)
                } else {
                    Image(systemName: "antenna.radiowaves.left.and.right").foregroundColor(MS.accent)
                }
            }
            .widgetURL(URL(string: st.unread > 0 ? "meshspeed://czaty" : "meshspeed://pulpit"))
            .keylineTint(MS.accent)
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
