import Foundation
import Capacitor
import CoreBluetooth
import NordicDFU

/// Aktualizacja firmware repeatera nRF52 przez Bluetooth: biblioteka Nordic DFU (legacy DFU bootloadera Adafruit/OTAFIX).
/// JS: MeshDfu.start({ deviceId, zip (base64), prn, kind: "application" | "bootloader" }) → zdarzenia „dfu”: { state, percent, speed, message }.
@objc(MeshDfuPlugin)
public class MeshDfuPlugin: CAPPlugin, CAPBridgedPlugin, DFUServiceDelegate, DFUProgressDelegate, LoggerDelegate {
    public let identifier = "MeshDfuPlugin"
    public let jsName = "MeshDfu"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "abort", returnType: CAPPluginReturnPromise)
    ]

    private var controller: DFUServiceController?
    private var initiator: DFUServiceInitiator?

    @objc func start(_ call: CAPPluginCall) {
        guard let id = call.getString("deviceId"), let uuid = UUID(uuidString: id) else {
            call.reject("brak identyfikatora urządzenia"); return
        }
        guard let b64 = call.getString("zip"), let data = Data(base64Encoded: b64) else {
            call.reject("brak pliku firmware"); return
        }
        if controller != nil { call.reject("aktualizacja już trwa"); return }
        let firmware: DFUFirmware
        // „bootloader”: paczka SoftDevice + bootloader (OTAFIX), inaczej sama aplikacja
        let kind: DFUFirmwareType = call.getString("kind") == "bootloader" ? .softdeviceBootloader : .application
        do { firmware = try DFUFirmware(zipFile: data, type: kind) }
        catch { call.reject("zły plik firmware: \(error.localizedDescription)"); return }
        let ini = DFUServiceInitiator(queue: nil)
        ini.delegate = self
        ini.progressDelegate = self
        ini.logger = self
        ini.packetReceiptNotificationParameter = UInt16(call.getInt("prn") ?? 12)
        ini.connectionTimeout = 20
        ini.alternativeAdvertisingNameEnabled = false
        initiator = ini
        controller = ini.with(firmware: firmware).start(targetWithIdentifier: uuid)
        if controller == nil { initiator = nil; call.reject("nie udało się rozpocząć aktualizacji"); return }
        call.resolve()
    }

    @objc func abort(_ call: CAPPluginCall) {
        let c = controller
        let ok = c?.abort() ?? false
        // gdy biblioteka po przerwaniu nie zgłosi już zakończenia, po 5 s zwalniamy wtyczkę
        DispatchQueue.main.asyncAfter(deadline: .now() + 5) { [weak self] in
            if let s = self, c != nil, s.controller === c { s.finish() }
        }
        call.resolve(["aborted": ok])
    }

    private func emit(_ d: [String: Any]) { notifyListeners("dfu", data: d) }
    private func finish() { controller = nil; initiator = nil }

    public func dfuStateDidChange(to state: DFUState) {
        let names: [DFUState: String] = [.connecting: "connecting", .starting: "starting", .enablingDfuMode: "enabling",
                                         .uploading: "uploading", .validating: "validating", .disconnecting: "disconnecting",
                                         .completed: "completed", .aborted: "aborted"]
        emit(["state": names[state] ?? "unknown"])
        if state == .completed || state == .aborted { finish() }
    }

    public func dfuError(_ error: DFUError, didOccurWithMessage message: String) {
        emit(["state": "error", "code": error.rawValue, "message": message])
        finish()
    }

    public func dfuProgressDidChange(for part: Int, outOf totalParts: Int, to progress: Int,
                                     currentSpeedBytesPerSecond: Double, avgSpeedBytesPerSecond: Double) {
        emit(["state": "uploading", "percent": progress, "speed": avgSpeedBytesPerSecond, "part": part, "parts": totalParts])
    }

    public func logWith(_ level: LogLevel, message: String) {
        if level.rawValue >= LogLevel.application.rawValue { emit(["state": "log", "message": message]) }
    }
}
