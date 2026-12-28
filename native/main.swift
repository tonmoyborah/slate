import AppKit
import Carbon.HIToolbox
import WebKit

/// Serves the interface from inside the app bundle. Nothing is loaded from the network.
final class Files: NSObject, WKURLSchemeHandler {
    let root: URL
    init(_ root: URL) { self.root = root.standardizedFileURL }
    func webView(_ w: WKWebView, start task: WKURLSchemeTask) {
        let url = task.request.url!, file = root.appendingPathComponent(url.path == "/" ? "index.html" : url.path).standardizedFileURL
        guard file.path.hasPrefix(root.path + "/"), let data = try? Data(contentsOf: file) else {
            task.didFailWithError(URLError(.fileDoesNotExist)); return
        }
        let type = ["html": "text/html", "css": "text/css", "js": "text/javascript"][file.pathExtension] ?? "application/octet-stream"
        task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: ["Content-Type": type + "; charset=utf-8", "Cache-Control": "no-store"])!)
        task.didReceive(data); task.didFinish()
    }
    func webView(_ w: WKWebView, stop task: WKURLSchemeTask) {}
}

final class Web: WKWebView {
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }       // the first click on an inactive window counts
}

final class App: NSObject, NSApplicationDelegate, NSWindowDelegate, WKScriptMessageHandler, WKNavigationDelegate {
    private var window: NSWindow!, web: Web!
    private let engine = Engine(), work = DispatchQueue(label: "slate.engine", qos: .userInitiated)
    private var stream: FSEventStreamRef?, timer: Timer?, mouseDown: NSEvent?, hotKey: EventHotKeyRef?
    private var lastJSON = "", ready = false, running = false, again = false, lastRun = Date.distantPast

    // MARK: launch

    func applicationDidFinishLaunching(_ n: Notification) {
        buildMenu(); buildWindow(); watch(); registerHotKey()
        NSEvent.addLocalMonitorForEvents(matching: .leftMouseDown) { [weak self] e in self?.mouseDown = e; return e }
        for name in [Notification.Name.NSProcessInfoPowerStateDidChange, ProcessInfo.thermalStateDidChangeNotification] {
            NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in self?.pace() }
        }
        refresh()
    }

    private func buildWindow() {
        let conf = WKWebViewConfiguration()
        let dev = ProcessInfo.processInfo.environment["SLATE_WEB"].map { URL(fileURLWithPath: $0) }
        conf.setURLSchemeHandler(Files(dev ?? Bundle.main.resourceURL!.appendingPathComponent("web")), forURLScheme: "slate")
        conf.userContentController.add(self, name: "slate")
        let prefs = UserDefaults.standard.string(forKey: "prefs") ?? "{}", region = Locale.current.region?.identifier ?? ""
        conf.userContentController.addUserScript(WKUserScript(source: "window.__prefs = \(prefs); window.__region = '\(region)';", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        if #available(macOS 12.3, *) { conf.preferences.isElementFullscreenEnabled = false }
        fullFrameRate(conf.preferences)

        web = Web(frame: .zero, configuration: conf); web.navigationDelegate = self
        web.underPageBackgroundColor = NSColor(red: 0.03, green: 0.05, blue: 0.08, alpha: 1)
        web.allowsMagnification = false
        if dev != nil, #available(macOS 13.3, *) { web.isInspectable = true }

        let screen = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let size = NSSize(width: min(1440, screen.width * 0.94), height: min(900, screen.height * 0.94))
        window = NSWindow(contentRect: NSRect(origin: .zero, size: size), styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
        window.title = "Slate"; window.titleVisibility = .hidden; window.titlebarAppearsTransparent = true; window.titlebarSeparatorStyle = .none
        window.backgroundColor = web.underPageBackgroundColor; window.appearance = NSAppearance(named: .darkAqua)
        window.minSize = NSSize(width: 860, height: 560); window.isReleasedWhenClosed = false; window.delegate = self; window.collectionBehavior = [.fullScreenPrimary]
        window.contentView = web; window.center(); window.setFrameAutosaveName("Slate")
        web.load(URLRequest(url: URL(string: "slate://app/index.html")!))
        window.makeKeyAndOrderFront(nil); window.makeFirstResponder(web); NSApp.activate(ignoringOtherApps: true); placeLights()
    }

    /// WebKit caps pages near 60 fps by default; lift that on displays that go higher. Skipped if the switch is ever renamed.
    private func fullFrameRate(_ p: WKPreferences) {
        let list = NSSelectorFromString("_features"), set = NSSelectorFromString("_setEnabled:forFeature:")
        guard (WKPreferences.self as AnyObject).responds(to: list), p.responds(to: set),
              let features = (WKPreferences.self as AnyObject).perform(list)?.takeUnretainedValue() as? [NSObject] else { return }
        typealias Set = @convention(c) (AnyObject, Selector, Bool, AnyObject) -> Void
        for f in features where f.responds(to: NSSelectorFromString("key")) && f.value(forKey: "key") as? String == "PreferPageRenderingUpdatesNear60FPSEnabled" {
            unsafeBitCast(p.method(for: set), to: Set.self)(p, set, false, f)
        }
    }

    /// Centre the window buttons on the top bar, and keep the invisible title bar from covering its controls.
    private func placeLights() {
        guard !window.styleMask.contains(.fullScreen), let close = window.standardWindowButton(.closeButton), let bar = close.superview, let box = bar.superview, let host = box.superview else { return }
        box.frame = NSRect(x: 0, y: host.bounds.height - 64, width: 86, height: 64); bar.frame = box.bounds
        for (i, k) in [NSWindow.ButtonType.closeButton, .miniaturizeButton, .zoomButton].enumerated() {
            guard let b = window.standardWindowButton(k) else { continue }
            b.setFrameOrigin(NSPoint(x: 24 + CGFloat(i) * (b.frame.width + 7), y: (64 - b.frame.height) / 2))
        }
    }
    func windowDidResize(_ n: Notification) { placeLights() }
    func windowDidExitFullScreen(_ n: Notification) { placeLights() }
    func windowDidBecomeKey(_ n: Notification) { placeLights(); pace(); refresh() }
    func windowDidResignKey(_ n: Notification) { placeLights(); pace() }
    func windowDidChangeOcclusionState(_ n: Notification) { pace() }

    /// Tells the page how much drawing is worth doing: less behind other windows or when the Mac is hot or saving power, none when unseen.
    private func pace() {
        let info = ProcessInfo.processInfo, saver = info.isLowPowerModeEnabled || info.thermalState == .serious || info.thermalState == .critical
        js("slate.pace({ front: \(window.isKeyWindow), seen: \(window.occlusionState.contains(.visible)), saver: \(saver) })")
    }

    // MARK: reading Claude's files

    private func watch() {
        var ctx = FSEventStreamContext(version: 0, info: Unmanaged.passUnretained(self).toOpaque(), retain: nil, release: nil, copyDescription: nil)
        let paths = engine.watched.filter { FileManager.default.fileExists(atPath: $0) }
        stream = FSEventStreamCreate(nil, { _, info, _, _, _, _ in Unmanaged<App>.fromOpaque(info!).takeUnretainedValue().refresh() }, &ctx,
                                     paths as CFArray, FSEventStreamEventId(kFSEventStreamEventIdSinceNow), 0.2, FSEventStreamCreateFlags(kFSEventStreamCreateFlagNoDefer))
        if let s = stream { FSEventStreamSetDispatchQueue(s, .main); FSEventStreamStart(s) }
        // An agent that quits leaves no file change behind, so look again now and then.
        timer = Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { [weak self] _ in self?.refresh() }
    }

    func refresh() {
        if running { again = true; return }
        running = true
        let wait = max(0, (NSApp.isActive ? 0.7 : 2) - Date().timeIntervalSince(lastRun))   // about once a second in front, every two behind
        work.asyncAfter(deadline: .now() + wait) { [self] in
            let json = autoreleasepool { () -> String in
                guard let d = try? JSONSerialization.data(withJSONObject: engine.snapshot(), options: [.sortedKeys]) else { return "[]" }
                return String(decoding: d, as: UTF8.self)
            }
            DispatchQueue.main.async { [self] in
                running = false; lastRun = Date()
                if json != lastJSON { lastJSON = json; push() }
                if again { again = false; refresh() }
            }
        }
    }
    private func push() { if ready, !lastJSON.isEmpty { js("slate.data(\(lastJSON))") } }
    private func js(_ s: String) { if ready { web.evaluateJavaScript(s) { _, e in if let e { NSLog("Slate page error: %@", "\(e)") } } } }

    // MARK: messages from the page

    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        guard let b = m.body as? [String: Any], let cmd = b["cmd"] as? String else { return }
        switch cmd {
        case "ready": ready = true; pace(); push()
        case "haptic": NSHapticFeedbackManager.defaultPerformer.perform(b["kind"] as? String == "firm" ? .levelChange : .alignment, performanceTime: .now)
        case "prefs": if let j = b["json"] as? String, (try? JSONSerialization.jsonObject(with: Data(j.utf8))) is [String: Any] { UserDefaults.standard.set(j, forKey: "prefs") }
        case "copy": if let t = b["text"] as? String { NSPasteboard.general.clearContents(); NSPasteboard.general.setString(t, forType: .string) }
        case "badge": let n = (b["n"] as? NSNumber)?.intValue ?? 0; NSApp.dockTile.badgeLabel = n > 0 ? "\(n)" : nil
        case "drag": if let e = mouseDown { window.performDrag(with: e) }
        case "zoomWindow": window.zoom(nil)
        case "open":
            // Only ever a link to one of the user's own threads.
            guard let s = b["url"] as? String, s.range(of: "^(claude://claude\\.ai/epitaxy/local_[A-Za-z0-9-]+|codex://threads/[0-9A-Fa-f-]+)\\z", options: .regularExpression) != nil, let u = URL(string: s) else { return }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.16) { NSWorkspace.shared.open(u) }
        default: break
        }
    }
    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(a.request.url?.scheme == "slate" ? .allow : .cancel)
    }
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) { ready = false; w.reload() }

    // MARK: summon with a key from anywhere

    /// Control-Option-Space is also macOS's "next input source", so people who type in several languages need another choice.
    private let shortcuts: [(name: String, key: Int, mods: Int)] = [
        ("Control-Option-Space", kVK_Space, controlKey | optionKey), ("Control-Option-S", kVK_ANSI_S, controlKey | optionKey),
        ("Control-Option-Command-Space", kVK_Space, controlKey | optionKey | cmdKey), ("None", -1, 0)]
    private let shortcutMenu = NSMenu(title: "Shortcut")

    private func registerHotKey() {
        var spec = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        InstallEventHandler(GetApplicationEventTarget(), { _, _, me in Unmanaged<App>.fromOpaque(me!).takeUnretainedValue().toggle(); return noErr }, 1, &spec, Unmanaged.passUnretained(self).toOpaque(), nil)
        use(shortcut: UserDefaults.standard.integer(forKey: "shortcut"))
    }
    @discardableResult private func use(shortcut i: Int) -> Bool {
        if let h = hotKey { UnregisterEventHotKey(h); hotKey = nil }
        let s = shortcuts.indices.contains(i) ? shortcuts[i] : shortcuts[0]
        let status = s.key < 0 ? noErr : RegisterEventHotKey(UInt32(s.key), UInt32(s.mods), EventHotKeyID(signature: 0x534C4154, id: 1), GetApplicationEventTarget(), 0, &hotKey)
        for m in shortcutMenu.items { m.state = m.title == s.name ? .on : .off }
        NSLog("Slate shortcut %@: %@", s.name, status == noErr ? "ready" : "unavailable (\(status))")
        return status == noErr
    }
    @objc private func pickShortcut(_ m: NSMenuItem) {
        UserDefaults.standard.set(m.tag, forKey: "shortcut")
        if !use(shortcut: m.tag) { let a = NSAlert(); a.messageText = "\(m.title) is taken"; a.informativeText = "Another app already uses it. Pick a different shortcut."; a.runModal() }
    }
    private func toggle() { if NSApp.isActive && window.isKeyWindow { NSApp.hide(nil) } else { show() } }
    private func show() { NSApp.unhide(nil); window.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true); js("slate.summon()") }
    func applicationShouldHandleReopen(_ a: NSApplication, hasVisibleWindows v: Bool) -> Bool { if !v { show() }; return true }
    func applicationShouldTerminateAfterLastWindowClosed(_ a: NSApplication) -> Bool { false }

    // MARK: menus

    @objc private func bigger() { js("slate.size(1)") }
    @objc private func smaller() { js("slate.size(-1)") }
    @objc private func normal() { js("slate.size(0)") }
    @objc private func find() { js("slate.search()") }
    @objc private func scene(_ i: NSMenuItem) { js("slate.scene(\(i.tag))") }

    private func buildMenu() {
        let main = NSMenu()
        func menu(_ title: String, _ items: [NSMenuItem]) { let i = NSMenuItem(), m = NSMenu(title: title); items.forEach(m.addItem); i.submenu = m; main.addItem(i) }
        func item(_ t: String, _ a: Selector?, _ k: String = "", _ mods: NSEvent.ModifierFlags = .command, tag: Int = 0) -> NSMenuItem {
            let i = NSMenuItem(title: t, action: a, keyEquivalent: k); i.keyEquivalentModifierMask = mods; i.tag = tag; return i
        }
        for (i, s) in shortcuts.enumerated() { let m = item(s.name, #selector(pickShortcut(_:)), tag: i); m.target = self; shortcutMenu.addItem(m) }
        let shortcut = NSMenuItem(title: "Show or Hide Slate With", action: nil, keyEquivalent: ""); shortcut.submenu = shortcutMenu
        menu("Slate", [item("About Slate", #selector(NSApplication.orderFrontStandardAboutPanel(_:))), .separator(), shortcut, .separator(),
                       item("Hide Slate", #selector(NSApplication.hide(_:)), "h"), item("Hide Others", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]), .separator(),
                       item("Quit Slate", #selector(NSApplication.terminate(_:)), "q")])
        menu("Edit", [item("Cut", #selector(NSText.cut(_:)), "x"), item("Copy", #selector(NSText.copy(_:)), "c"), item("Paste", #selector(NSText.paste(_:)), "v"),
                      item("Select All", #selector(NSText.selectAll(_:)), "a"), .separator(), item("Find a Thread", #selector(find), "f")])
        menu("View", [item("Larger Cards", #selector(bigger), "="), item("Smaller Cards", #selector(smaller), "-"), item("Default Size", #selector(normal), "0"), .separator(),
                      item("Dunes", #selector(scene(_:)), "1", tag: 0), item("Horizon", #selector(scene(_:)), "2", tag: 1), item("Above", #selector(scene(_:)), "3", tag: 2), .separator(),
                      item("Enter Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control])])
        menu("Window", [item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"), item("Zoom", #selector(NSWindow.performZoom(_:))), item("Close", #selector(NSWindow.performClose(_:)), "w")])
        NSApp.mainMenu = main; NSApp.windowsMenu = main.items.last?.submenu
    }
}

let app = NSApplication.shared
let delegate = App()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
