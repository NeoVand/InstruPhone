import UIKit
import WebKit

final class InstrumentViewController: UIViewController, WKNavigationDelegate, WKUIDelegate,
                                      WKDownloadDelegate, UIDocumentPickerDelegate {
    private let server = AssetServer()
    private let tide = TideView()
    private let handTracker = HandTracker()
    private var home: URL?
    private var webView: WKWebView!
    private var exportFile: URL?
    private var nextContactID = 0
    private var contactIDs: [ObjectIdentifier: Int] = [:]
    private var contacts: [[Double]] = []
    private var contactInFlight = false
    private var contactPending = false
    private var clearPending = false

    override func loadView() {
        let stage = UIView()
        stage.backgroundColor = UIColor(red: 0.008, green: 0.027, blue: 0.063, alpha: 1)
        let config = WKWebViewConfiguration()
        config.userContentController.addUserScript(WKUserScript(
            source: "window.instruContactBridge = true",
            injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController.addScriptMessageHandler(handTracker, contentWorld: .page, name: "hand")
        if let tide {
            config.userContentController.add(tide, name: "tide")
            tide.frame = stage.bounds
            tide.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            stage.addSubview(tide)
        }
        config.websiteDataStore = .nonPersistent()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.isOpaque = false
        webView.backgroundColor = .clear
        webView.scrollView.backgroundColor = .clear
        webView.underPageBackgroundColor = .clear
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.scrollView.bounces = false
        webView.scrollView.delaysContentTouches = false
        #if DEBUG
        webView.isInspectable = true
        #endif
        webView.frame = stage.bounds
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        stage.addSubview(webView)
        view = stage
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(activate), name: UIApplication.didBecomeActiveNotification, object: nil)
        center.addObserver(self, selector: #selector(pause), name: UIApplication.willResignActiveNotification, object: nil)
        if UIApplication.shared.applicationState == .active { activate() }
        start()
    }

    @objc private func activate() { tide?.isActive = true }
    @objc private func pause() {
        tide?.isActive = false
        clearContacts()
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        clearContacts()
    }

    func updateContacts(_ touches: Set<UITouch>) {
        guard let webView, let home, webView.url == home, webView.window != nil,
              presentedViewController == nil else { return clearContacts() }
        var active: [ObjectIdentifier: Int] = [:]
        var rows: [[Double]] = []
        for touch in touches where touch.type == .direct {
            guard touch.phase == .began || touch.phase == .moved || touch.phase == .stationary,
                  touch.view?.isDescendant(of: webView) == true else { continue }
            // UIKit objects never leave the event callback. IDs are local
            // sequence numbers, stable only for the lifetime of each finger.
            let key = ObjectIdentifier(touch)
            if contactIDs[key] == nil { nextContactID += 1 }
            let id = contactIDs[key] ?? nextContactID
            active[key] = id
            let point = touch.location(in: webView)
            rows.append([Double(id), Double(point.x), Double(point.y), Double(touch.majorRadius * 2)])
        }
        if rows.isEmpty { return clearContacts() }
        contactIDs = active
        rows.sort { $0[0] < $1[0] }
        guard rows != contacts else { return }
        contacts = rows
        contactPending = true
        flushContacts()
    }

    func clearContacts() {
        guard !contacts.isEmpty else { return }
        contactIDs.removeAll()
        contacts.removeAll()
        contactPending = false
        clearPending = true
        flushContacts()
    }

    // One call in flight. Replace superseded moves with the latest complete
    // chord, preserving a lift before the next chord even when WebKit is busy.
    private func flushContacts() {
        guard !contactInFlight, clearPending || contactPending,
              let home, webView.url == home else { return }
        let rows = clearPending ? [] : contacts
        if clearPending { clearPending = false } else { contactPending = false }
        contactInFlight = true
        webView.callAsyncJavaScript("window.instruContacts?.(rows)", arguments: ["rows": rows],
                                    in: nil, in: .page) { [weak self] _ in
            self?.contactInFlight = false
            self?.flushContacts()
        }
    }

    deinit {
        server.stop()
    }

    private func start() {
        server.start { [weak self] result in
            guard let self else { return }
            switch result {
            case .success(let url):
                home = url
                handTracker.home = url
                webView.load(URLRequest(url: url))
            case .failure(let error):
                showLoadError(error)
            }
        }
    }

    private func showLoadError(_ error: Error) {
        guard (error as NSError).code != NSURLErrorCancelled, presentedViewController == nil else { return }
        let alert = UIAlertController(title: "Couldn’t open InstruPhone",
                                      message: error.localizedDescription, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Try Again", style: .default) { [weak self] _ in self?.start() })
        present(alert, animated: true)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
                 withError error: Error) {
        showLoadError(error)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        showLoadError(error)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        if let home { webView.load(URLRequest(url: home)) }
    }

    #if DEBUG
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        let args = ProcessInfo.processInfo.arguments
        guard args.contains("--check-instrument"),
              let test = Bundle.main.url(forResource: "SmokeTest", withExtension: "js"),
              let script = try? String(contentsOf: test, encoding: .utf8) else { return }
        Task {
            do {
                let result = try await webView.callAsyncJavaScript(
                    script, arguments: ["checkExport": args.contains("--check-export")],
                    in: nil, contentWorld: .page)
                print("InstruPhone check", result ?? "no result")
            } catch {
                print("InstruPhone check failed", error)
            }
            fflush(stdout)
        }
    }
    #endif

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let home, let url = action.request.url else { return .cancel }
        if action.shouldPerformDownload && action.sourceFrame.isMainFrame &&
            url.absoluteString.hasPrefix("blob:" + home.absoluteString) {
            return exportFile == nil ? .download : .cancel
        }
        return url == home && action.targetFrame?.isMainFrame == true ? .allow : .cancel
    }

    // Only the bundled instrument can request input. Ask on the player's button press.
    private func permission(_ origin: WKSecurityOrigin, _ frame: WKFrameInfo) -> WKPermissionDecision {
        guard let home, frame.isMainFrame, origin.protocol == home.scheme,
              origin.host == home.host, origin.port == home.port else { return .deny }
        return .prompt
    }

    func webView(_ webView: WKWebView, decideMediaCapturePermissionsFor origin: WKSecurityOrigin,
                 initiatedBy frame: WKFrameInfo, type: WKMediaCaptureType) async -> WKPermissionDecision {
        guard type == .camera else { return .deny }
        return permission(origin, frame)
    }

    func webView(_ webView: WKWebView, requestDeviceOrientationAndMotionPermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(permission(origin, frame))
    }

    // WebKit writes the in-memory blob directly. Don't serialize recordings through a JS bridge.
    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                  suggestedFilename: String) async -> URL? {
        guard exportFile == nil, response.mimeType == "audio/wav" else { return nil }
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        do {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
            let valid = suggestedFilename.range(of: #"^InstruPhone-[0-9-]+\.wav$"#, options: .regularExpression)
            let file = directory.appendingPathComponent(valid == nil ? "InstruPhone.wav" : suggestedFilename)
            exportFile = file
            return file
        } catch {
            showExportError()
            return nil
        }
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let exportFile else { return }
        let picker = UIDocumentPickerViewController(forExporting: [exportFile], asCopy: true)
        picker.delegate = self
        present(picker, animated: true)
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        clearExport()
        showExportError()
    }

    private func showExportError() {
        let alert = UIAlertController(title: "Couldn’t save WAV", message: "Your take is still available. Try saving again.",
                                      preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default))
        present(alert, animated: true)
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) { clearExport() }
    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) { clearExport() }

    private func clearExport() {
        if let exportFile { try? FileManager.default.removeItem(at: exportFile.deletingLastPathComponent()) }
        exportFile = nil
    }
}
