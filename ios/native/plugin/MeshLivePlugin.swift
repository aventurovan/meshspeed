import UserNotifications
import Foundation
import UIKit
import Capacitor
import ActivityKit
import WidgetKit

// Wtyczka Capacitor (JS: registerPlugin('MeshLive')): stan radia → widżety (App Group) i karta Live Activity
// „połączony z radiem” na ekranie blokady i w Dynamic Island.
@objc(MeshLivePlugin)
public class MeshLivePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "MeshLivePlugin"
    public let jsName = "MeshLive"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "update", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "end", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openUrl", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "haptic", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "badge", returnType: CAPPluginReturnPromise),
    ]

    private var mapperObs: NSObjectProtocol?
    public override func load() {
        mapperObs = NotificationCenter.default.addObserver(forName: MeshShared.mapperNote, object: nil, queue: .main) { [weak self] n in
            guard let a = n.userInfo?["action"] as? String else { return }
            UserDefaults(suiteName: MeshShared.group)?.removeObject(forKey: MeshShared.mapperKey)
            self?.notifyListeners("mapper", data: ["action": a], retainUntilConsumed: true)
        }
        // przycisk dotknięty, gdy aplikacja dopiero startowała
        if let d = UserDefaults(suiteName: MeshShared.group), let a = d.string(forKey: MeshShared.mapperKey) {
            d.removeObject(forKey: MeshShared.mapperKey)
            notifyListeners("mapper", data: ["action": a], retainUntilConsumed: true)
        }
    }

    private var lastReload = Date.distantPast
    private var reloadPending = false
    private var lastLive: Data?

    @objc func update(_ call: CAPPluginCall) {
        let dict = call.options ?? [:]
        guard JSONSerialization.isValidJSONObject(dict), let data = try? JSONSerialization.data(withJSONObject: dict) else { call.resolve(); return }
        MeshShared.save(data)
        reloadWidgets()
        if #available(iOS 16.2, *), let s = MeshSnap.decode(data) {
            DispatchQueue.main.async { self.live(s) }
        }
        call.resolve()
    }

    /// krótki „klik” Taptic Engine (przytrzymanie wiadomości)
    @objc func haptic(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let g = UIImpactFeedbackGenerator(style: .medium)
            g.prepare()
            g.impactOccurred()
        }
        call.resolve()
    }

    /// licznik nieprzeczytanych na ikonie aplikacji
    @objc func badge(_ call: CAPPluginCall) {
        let n = max(0, call.getInt("count") ?? 0)
        DispatchQueue.main.async {
            if #available(iOS 16.0, *) {
                UNUserNotificationCenter.current().setBadgeCount(n) { _ in }
            } else {
                UIApplication.shared.applicationIconBadgeNumber = n
            }
        }
        call.resolve()
    }

    /// otwarcie adresu http(s) z wiadomości w Safari
    @objc func openUrl(_ call: CAPPluginCall) {
        guard let s = call.getString("url"), let u = URL(string: s), let sc = u.scheme?.lowercased(), sc == "http" || sc == "https" else { call.reject("zły adres"); return }
        DispatchQueue.main.async {
            UIApplication.shared.open(u, options: [:]) { ok in if ok { call.resolve() } else { call.reject("nie otwarto") } }
        }
    }

    @objc func end(_ call: CAPPluginCall) {
        if #available(iOS 16.2, *) {
            let acts = Activity<MeshAttributes>.activities
            lastLive = nil; endWork?.cancel(); endWork = nil
            Task { for a in acts { await a.end(nil, dismissalPolicy: .immediate) } }
        }
        call.resolve()
    }

    /// odświeżenie widżetów najwyżej co 20 s (iOS ogranicza liczbę odświeżeń)
    private func reloadWidgets() {
        DispatchQueue.main.async {
            let wait = 20 - Date().timeIntervalSince(self.lastReload)
            if wait <= 0 {
                self.lastReload = Date()
                WidgetCenter.shared.reloadAllTimelines()
            } else if !self.reloadPending {
                self.reloadPending = true
                DispatchQueue.main.asyncAfter(deadline: .now() + wait) {
                    self.reloadPending = false
                    self.lastReload = Date()
                    WidgetCenter.shared.reloadAllTimelines()
                }
            }
        }
    }

    /// Jedna karta Live Activity na raz. Przy rozłączeniu (np. przełączenie na aplikację Mapper, która przejmuje radio)
    /// karta NIE jest kończona, tylko przechodzi w „rozłączono” i znika po 5 min — po ponownym połączeniu ta sama karta
    /// wraca do „połączono”. Wcześniej każde rozłączenie zostawiało starą kartę, a połączenie zakładało nową (stos kart).
    private var endWork: DispatchWorkItem?

    @available(iOS 16.2, *)
    private func live(_ s: MeshSnap) {
        let st = s.liveState
        let enc = try? JSONEncoder().encode(st)
        let all = Activity<MeshAttributes>.activities
        let active = all.filter { $0.activityState == .active || $0.activityState == .stale }
        // porządek: zostaw jedną kartę, resztę (także zakończone, wiszące na ekranie blokady) usuń od razu
        let keep = active.first
        for a in all where a.id != keep?.id { Task { await a.end(nil, dismissalPolicy: .immediate) } }

        if s.connected ?? false {
            endWork?.cancel(); endWork = nil
            if let a = keep {
                if enc != lastLive {
                    lastLive = enc
                    Task { await a.update(ActivityContent(state: st, staleDate: Date().addingTimeInterval(1800))) }
                }
            } else if ActivityAuthorizationInfo().areActivitiesEnabled {
                do {
                    _ = try Activity.request(attributes: MeshAttributes(started: Date().timeIntervalSince1970),
                                             content: ActivityContent(state: st, staleDate: Date().addingTimeInterval(1800)), pushType: nil)
                    lastLive = enc
                } catch { /* aplikacja w tle albo karty wyłączone w Ustawieniach */ }
            }
        } else if let a = keep {
            if enc != lastLive {
                lastLive = enc
                Task { await a.update(ActivityContent(state: st, staleDate: Date().addingTimeInterval(300))) }
            }
            if endWork == nil {
                let w = DispatchWorkItem { [weak self] in
                    self?.endWork = nil; self?.lastLive = nil
                    Task { for x in Activity<MeshAttributes>.activities { await x.end(nil, dismissalPolicy: .immediate) } }
                }
                endWork = w
                DispatchQueue.main.asyncAfter(deadline: .now() + 300, execute: w)
            }
        }
    }
}
