import Foundation
import LocalAuthentication

/// Face ID / Touch ID / the iPhone passcode, through LocalAuthentication.
enum AppAuth {
    /// "ok" = the lock can be used, "none" = this iPhone has no passcode, "unavailable" = it cannot be used.
    static func status() -> String {
        let ctx = LAContext()
        var err: NSError?
        if ctx.canEvaluatePolicy(.deviceOwnerAuthentication, error: &err) { return "ok" }
        if let e = err, e.domain == LAError.errorDomain, e.code == LAError.Code.passcodeNotSet.rawValue { return "none" }
        return "unavailable"
    }

    static func authenticate(reason: String, completion: @escaping (Bool) -> Void) {
        let ctx = LAContext()
        ctx.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason) { ok, _ in
            DispatchQueue.main.async { completion(ok) }
        }
    }
}
