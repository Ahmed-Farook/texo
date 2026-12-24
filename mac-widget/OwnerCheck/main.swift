// Asks the Mac to recognise its owner: Touch ID, an Apple Watch or the Mac's password.
// Exits with 0 only if it did. Electron can only ask for Touch ID, which not every Mac has.
import Foundation
import LocalAuthentication

let context = LAContext()
let policy = LAPolicy.deviceOwnerAuthentication
guard context.canEvaluatePolicy(policy, error: nil) else { exit(2) }

let reason = CommandLine.arguments.dropFirst().first ?? "open your notes"
if reason == "--available" { exit(0) }

context.evaluatePolicy(policy, localizedReason: reason) { isOwner, _ in exit(isOwner ? 0 : 1) }
RunLoop.main.run()
