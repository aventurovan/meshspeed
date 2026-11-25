import Foundation
import ActivityKit

// Wspólne dla aplikacji i rozszerzenia widżetów: stan radia podawany z aplikacji (JS → MeshLivePlugin).

enum MeshShared {
    static let group = "group.pl.meshcoresouth.meshspeed"
    static let key = "snap"

    static func save(_ d: Data) {
        UserDefaults(suiteName: group)?.set(d, forKey: key)
    }
    static func load() -> MeshSnap? {
        guard let d = UserDefaults(suiteName: group)?.data(forKey: key) else { return nil }
        return MeshSnap.decode(d)
    }
}

struct MeshConv: Codable, Hashable {
    var key: String?
    var title: String?
    var kind: String?
    var text: String?
    var time: String?
    var unread: Double?
}

/// stan Mappera dla karty na ekranie blokady i na Apple Watch (pojawia się po wejściu w zakładkę Mapper, znika po rozłączeniu radia)
struct MeshMap: Codable, Hashable {
    var state: String?      // "ready" | "run"
    var pings: Double?
    var ok: Double?
    var reps: Double?
    var since: Double?      // start mapowania (ms)
    var paused: Bool?
    var lastName: String?   // ostatni ping: repeater, który odpowiedział najlepiej, albo "brak odpowiedzi"
    var lastSnr: String?
    var summary: String?    // podsumowanie ostatniej sesji (stan „gotowy”)
}

struct MeshSnap: Codable {
    var connected: Bool?
    var name: String?
    var model: String?
    var batt: Double?
    var volt: String?
    var near: Double?
    var unread: Double?
    var noise: Double?
    var lastConv: String?
    var lastText: String?
    var lastKey: String?
    var adv: String?
    var discovery: Bool?
    var convs: [MeshConv]?
    var ts: Double?
    var mapper: MeshMap?

    static func decode(_ d: Data) -> MeshSnap? { try? JSONDecoder().decode(MeshSnap.self, from: d) }

    /// połączony i stan świeży (aplikacja żyje)
    var isLive: Bool { (connected ?? false) && Date().timeIntervalSince1970 * 1000 - (ts ?? 0) < 600_000 }
    var battInt: Int { Int((batt ?? -1).rounded()) }
    var nearInt: Int { Int((near ?? 0).rounded()) }
    var unreadInt: Int { Int((unread ?? 0).rounded()) }
    var radioName: String { (name?.isEmpty == false ? name : nil) ?? "MeshSpeed" }
    var lastLine: String {
        let t = lastText ?? "", c = lastConv ?? ""
        if t.isEmpty { return "" }
        return c.isEmpty ? t : "\(c) · \(t)"
    }

    static let sample = MeshSnap(connected: true, name: "Pawlo_Bielsko", model: "Heltec V4", batt: 72, volt: "3,95 V", near: 3, unread: 16, noise: -112,
                                 lastConv: "#test", lastText: "Wojtek: Gdzie jesteś?", lastKey: "", adv: "Skrzyczne · 8,5 dB", discovery: false,
                                 convs: [MeshConv(key: "", title: "#test", kind: "ch", text: "Wojtek: Gdzie jesteś?", time: "08:12", unread: 3),
                                         MeshConv(key: "", title: "Public", kind: "ch", text: "BBK: Dobry wszystkim", time: "07:58", unread: 12),
                                         MeshConv(key: "", title: "Ania K.", kind: "dm", text: "Będę ok. 14", time: "07:41", unread: 1),
                                         MeshConv(key: "", title: "#bot", kind: "ch", text: "ML218: pogoda…", time: "06:30", unread: 0)],
                                 ts: Date().timeIntervalSince1970 * 1000)
}

func unreadText(_ n: Int) -> String {
    if n == 0 { return "Brak nowych wiadomości" }
    if n == 1 { return "1 nieprzeczytana" }
    let d = n % 10, h = n % 100
    return "\(n) " + ((2...4).contains(d) && !(12...14).contains(h) ? "nieprzeczytane" : "nieprzeczytanych")
}

@available(iOS 16.1, *)
struct MeshAttributes: ActivityAttributes {
    public struct ContentState: Codable, Hashable {
        var connected: Bool
        var name: String
        var model: String
        var batt: Int
        var volt: String
        var near: Int
        var unread: Int
        var lastLine: String
        // Mapper (opcjonalne — karta sprzed aktualizacji nadal się odczyta)
        var map: String?
        var mPings: Int?
        var mOk: Int?
        var mReps: Int?
        var mSince: Double?
        var mPaused: Bool?
        var mLast: String?
        var mSnr: String?
        var mSummary: String?
    }
    var started: Double
}

@available(iOS 16.1, *)
extension MeshSnap {
    var liveState: MeshAttributes.ContentState {
        MeshAttributes.ContentState(connected: connected ?? false, name: radioName, model: model ?? "", batt: battInt, volt: volt ?? "",
                                    near: nearInt, unread: unreadInt, lastLine: lastLine,
                                    map: mapper?.state, mPings: mapper?.pings.map { Int($0) }, mOk: mapper?.ok.map { Int($0) }, mReps: mapper?.reps.map { Int($0) },
                                    mSince: mapper?.since, mPaused: mapper?.paused, mLast: mapper?.lastName, mSnr: mapper?.lastSnr, mSummary: mapper?.summary)
    }
}

/// przyciski Start / Stop Mappera z karty (ekran blokady, Dynamic Island, Apple Watch) → aplikacja (MeshLivePlugin → JS)
extension MeshShared {
    static let mapperKey = "mapperAction"
    static let mapperNote = Notification.Name("MeshMapperAction")
    static func mapperAction(_ a: String) {
        UserDefaults(suiteName: group)?.set(a, forKey: mapperKey)
        NotificationCenter.default.post(name: mapperNote, object: nil, userInfo: ["action": a])
    }
}

#if canImport(AppIntents)
import AppIntents
@available(iOS 17.0, *)
struct MapperIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Mapper MeshSpeed"
    static var isDiscoverable: Bool = false
    @Parameter(title: "Akcja") var action: String
    init() {}
    init(action: String) { self.action = action }
    func perform() async throws -> some IntentResult {
        MeshShared.mapperAction(action)
        return .result()
    }
}
#endif
