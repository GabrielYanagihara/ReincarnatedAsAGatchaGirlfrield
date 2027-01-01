import AVFoundation
import UIKit
import WebKit

/// Serves the bundled game files at game://app/ so the whole game runs offline.
final class GameFiles: NSObject, WKURLSchemeHandler {
    private let root = Bundle.main.resourceURL!.appendingPathComponent("www", isDirectory: true).standardizedFileURL
    private let types = ["html": "text/html", "js": "text/javascript", "css": "text/css", "json": "application/json", "webp": "image/webp",
                         "png": "image/png", "jpg": "image/jpeg", "mp3": "audio/mpeg", "woff2": "font/woff2", "glb": "model/gltf-binary", "txt": "text/plain"]

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return task.didFailWithError(URLError(.badURL)) }
        let file = root.appendingPathComponent(url.path).standardizedFileURL
        guard file.path.hasPrefix(root.path + "/"), let data = try? Data(contentsOf: file, options: .mappedIfSafe) else {
            return reply(task, url, 404, [:], Data())
        }
        var head = ["Content-Type": types[file.pathExtension.lowercased()] ?? "application/octet-stream", "Accept-Ranges": "bytes"]
        if let range = task.request.value(forHTTPHeaderField: "Range"), range.hasPrefix("bytes="), !data.isEmpty {
            let parts = range.dropFirst(6).split(separator: "-", omittingEmptySubsequences: false)
            if let from = parts.first.flatMap({ Int($0) }), from < data.count {
                let to = min(parts.count > 1 ? Int(parts[1]) ?? data.count - 1 : data.count - 1, data.count - 1)
                if to >= from {
                    head["Content-Range"] = "bytes \(from)-\(to)/\(data.count)"
                    return reply(task, url, 206, head, data.subdata(in: from..<to + 1))
                }
            }
        }
        reply(task, url, 200, head, data)
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}

    private func reply(_ task: WKURLSchemeTask, _ url: URL, _ status: Int, _ head: [String: String], _ data: Data) {
        var head = head
        head["Content-Length"] = String(data.count)
        task.didReceive(HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: head)!)
        task.didReceive(data)
        task.didFinish()
    }
}

final class GameController: UIViewController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    private var web: WKWebView!
    private let light = UIImpactFeedbackGenerator(style: .light), heavy = UIImpactFeedbackGenerator(style: .heavy)
    private let privacy = UIButton(type: .custom)
    private var start = URL(string: "game://app/index.html")!

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { .all }

    override func viewDidLoad() {
        super.viewDidLoad()
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(GameFiles(), forURLScheme: "game")
        config.mediaTypesRequiringUserActionForPlayback = []
        config.allowsInlineMediaPlayback = true
        config.userContentController.add(self, name: "app")
        // Camera shake drives the haptics, so the web game needs no changes.
        config.userContentController.addUserScript(WKUserScript(source: """
        (() => { const post = m => window.webkit.messageHandlers.app.postMessage(m); let last = 0;
          const wait = setInterval(() => { const g = window.__game; if (!g || !g.shake) return; clearInterval(wait); const shake = g.shake;
            g.shake = k => { const t = performance.now(); if (k >= .2 && t - last > 90) { last = t; post({ tap: k }); } return shake(k); }; }, 250);
          let title = false; setInterval(() => { const t = window.__game?.state === 'title'; if (t !== title) { title = t; post({ title: t }); } }, 300);
          addEventListener('error', e => post({ log: 'error ' + (e.message || e.target?.src || e.target?.href) }), true);
          addEventListener('unhandledrejection', e => post({ log: 'rejected ' + e.reason }));
          for (const k of ['warn', 'error']) { const old = console[k]; console[k] = (...a) => { post({ log: k + ' ' + a.map(String).join(' ') }); old.apply(console, a); }; }
        })();
        """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        web = WKWebView(frame: view.bounds, configuration: config)
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        web.navigationDelegate = self
        web.uiDelegate = self
        web.isOpaque = false
        web.backgroundColor = .clear
        web.scrollView.isScrollEnabled = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.allowsLinkPreview = false
        view.backgroundColor = UIColor(named: "LaunchBg")
        view.addSubview(web)
        privacy.setTitle("Privacy", for: .normal)
        privacy.setTitleColor(.white, for: .normal)
        privacy.titleLabel?.font = .systemFont(ofSize: 13, weight: .medium)
        privacy.titleLabel?.layer.shadowOpacity = 0.7
        privacy.titleLabel?.layer.shadowOffset = .zero
        privacy.isHidden = true
        privacy.addAction(UIAction { [weak self] _ in self?.showPrivacy() }, for: .touchUpInside)
        privacy.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(privacy)
        NSLayoutConstraint.activate([
            privacy.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 4),
            privacy.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor, constant: -14),
            privacy.heightAnchor.constraint(equalToConstant: 44),
            privacy.widthAnchor.constraint(greaterThanOrEqualToConstant: 60)
        ])
        #if DEBUG
        web.isInspectable = true
        if let query = ProcessInfo.processInfo.environment["GAME_QUERY"] { start = URL(string: "game://app/index.html?\(query)")! }
        Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { [weak self] _ in
            self?.web.evaluateJavaScript("(()=>{const g=window.__game;return g?`state=${g.state} wave=${g.wave} fps=${g.perf?.fps} missing=[${g.failed}] kills=${g.run?.kills} size=${innerWidth}x${innerHeight}`:'loading'})()") { v, e in
                NSLog("GAMETEST %@", (v as? String) ?? "\(String(describing: e))")
            }
        }
        #endif
        web.load(URLRequest(url: start))
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any] else { return }
        if let force = body["tap"] as? Double { (force >= 0.45 ? heavy : light).impactOccurred(intensity: min(1, 0.4 + force)) }
        if let title = body["title"] as? Bool { privacy.isHidden = !title }
        #if DEBUG
        if let log = body["log"] as? String { NSLog("GAMELOG %@", log) }
        #endif
    }

    private func showPrivacy() {
        let text = "This app does not collect, store or share any personal information. It has no accounts, ads, purchases, analytics or tracking.\n\nYour best score and settings are saved only on this device, and deleting the app deletes them.\n\nThe links to the creator's Instagram, LinkedIn and website open outside the app and have their own privacy policies."
        let alert = UIAlertController(title: "Privacy policy", message: text, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Close", style: .default))
        present(alert, animated: true)
    }

    // Creator links open in Safari or the matching app; the game itself stays put.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url, url.scheme == "https" { UIApplication.shared.open(url) }
        return nil
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url, url.scheme == "https", action.targetFrame != nil else { return decisionHandler(.allow) }
        UIApplication.shared.open(url)
        decisionHandler(.cancel)
    }

    // iOS can stop the page when memory is short: start again instead of showing a blank screen.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        NSLog("GAMELOG web process ended")
        webView.load(URLRequest(url: start))
    }
}

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        try? AVAudioSession.sharedInstance().setCategory(.ambient)
        application.isIdleTimerDisabled = true
        return true
    }

    func application(_ application: UIApplication, configurationForConnecting session: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: nil, sessionRole: session.role)
        config.delegateClass = SceneDelegate.self
        return config
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        window = UIWindow(windowScene: scene)
        window?.rootViewController = GameController()
        window?.makeKeyAndVisible()
        #if DEBUG
        if ProcessInfo.processInfo.environment["GAME_LANDSCAPE"] != nil {
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) { scene.requestGeometryUpdate(.iOS(interfaceOrientations: .landscapeRight)) { NSLog("GAMELOG rotate \($0)") } }
        }
        #endif
    }
}
