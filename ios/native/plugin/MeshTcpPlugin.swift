import Foundation
import Capacitor
import Network

// Połączenie TCP z radiem MeshCore przez WiFi (firmware 1.18+, port 5000). Jedno połączenie naraz.
// JS: connect({host, port, timeout}) → {gen}; write({d: base64}); disconnect(). Zdarzenia: „data” {d}, „closed” {gen}.
@objc(MeshTcpPlugin)
public class MeshTcpPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "MeshTcpPlugin"
    public let jsName = "MeshTcp"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "connect", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "write", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "disconnect", returnType: CAPPluginReturnPromise),
    ]

    private let queue = DispatchQueue(label: "meshtcp")
    private var conn: NWConnection?
    private var gen = 0

    @objc func connect(_ call: CAPPluginCall) {
        guard let host = call.getString("host"), !host.isEmpty else { call.reject("brak adresu"); return }
        let portNum = call.getInt("port") ?? 5000
        let timeout = Double(call.getInt("timeout") ?? 8000) / 1000
        guard let port = NWEndpoint.Port(rawValue: UInt16(clamping: portNum)) else { call.reject("zły port"); return }
        queue.async {
            self.gen += 1
            let my = self.gen
            self.conn?.cancel()
            let tcp = NWProtocolTCP.Options()
            tcp.noDelay = true
            tcp.enableKeepalive = true
            tcp.keepaliveIdle = 20
            let params = NWParameters(tls: nil, tcp: tcp)
            params.prohibitedInterfaceTypes = [.cellular]   // radio jest w sieci lokalnej
            let c = NWConnection(host: NWEndpoint.Host(host), port: port, using: params)
            self.conn = c
            var answered = false
            let fail: (String) -> Void = { msg in
                if answered { return }
                answered = true
                if self.gen == my { self.gen += 1; self.conn = nil }
                c.cancel()
                call.reject(msg)
            }
            c.stateUpdateHandler = { st in
                switch st {
                case .ready:
                    if answered { return }
                    answered = true
                    call.resolve(["gen": my])
                    self.receive(c, my)
                case .failed(_), .cancelled:
                    if !answered { fail("radio nie odpowiada pod \(host):\(portNum)") }
                    else if self.gen == my {   // zerwane przez sieć albo radio, nie przez disconnect()
                        self.gen += 1; self.conn = nil
                        self.notifyListeners("closed", data: ["gen": my])
                    }
                case .waiting(_):
                    break   // brak trasy / odmowa — czekamy do limitu czasu
                default: break
                }
            }
            c.start(queue: self.queue)
            self.queue.asyncAfter(deadline: .now() + timeout) { fail("radio nie odpowiada pod \(host):\(portNum)") }
        }
    }

    private func receive(_ c: NWConnection, _ my: Int) {
        c.receive(minimumIncompleteLength: 1, maximumLength: 4096) { data, _, done, err in
            if self.gen != my { return }
            if let d = data, !d.isEmpty { self.notifyListeners("data", data: ["d": d.base64EncodedString()]) }
            if done || err != nil {
                self.gen += 1; self.conn = nil
                c.cancel()
                self.notifyListeners("closed", data: ["gen": my])
                return
            }
            self.receive(c, my)
        }
    }

    @objc func write(_ call: CAPPluginCall) {
        guard let s = call.getString("d"), let d = Data(base64Encoded: s) else { call.reject("brak danych"); return }
        queue.async {
            guard let c = self.conn else { call.reject("brak połączenia"); return }
            c.send(content: d, completion: .contentProcessed { e in
                if e != nil { call.reject("błąd zapisu") } else { call.resolve() }
            })
        }
    }

    @objc func disconnect(_ call: CAPPluginCall) {
        queue.async {
            self.gen += 1
            self.conn?.cancel()
            self.conn = nil
            call.resolve()
        }
    }
}
