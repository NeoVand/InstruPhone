import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession,
               options connectionOptions: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = InstrumentWindow(windowScene: scene)
        window.rootViewController = InstrumentViewController()
        self.window = window
        window.makeKeyAndVisible()
    }

    func sceneWillResignActive(_ scene: UIScene) {
        (window?.rootViewController as? InstrumentViewController)?.clearContacts()
    }
}

// WebKit receives its normal UIKit event first. No recognizer, hit-test
// override or gesture delay is involved in observing contact sizes.
private final class InstrumentWindow: UIWindow {
    override func sendEvent(_ event: UIEvent) {
        super.sendEvent(event)
        guard event.type == .touches, windowScene?.activationState == .foregroundActive,
              let instrument = rootViewController as? InstrumentViewController else { return }
        instrument.updateContacts(event.touches(for: self) ?? [])
    }
}
