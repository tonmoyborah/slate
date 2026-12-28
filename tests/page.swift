import AppKit
import WebKit
// Runs the page with invented threads in a real WebKit window and checks two things that only show up there:
// how often it redraws, and that it survives losing the graphics process. Needs a Mac with a screen.

let count = "window.__n = 0; { const p = WebGL2RenderingContext.prototype, d = p.drawArraysInstanced; p.drawArraysInstanced = function (...a) { window.__n++; return d.apply(this, a); }; }"
let conf = WKWebViewConfiguration()
conf.websiteDataStore = .nonPersistent()
conf.userContentController.addUserScript(WKUserScript(source: count, injectionTime: .atDocumentStart, forMainFrameOnly: true))
let web = WKWebView(frame: NSRect(x: 0, y: 0, width: 1000, height: 640), configuration: conf)
let window = NSWindow(contentRect: web.frame, styleMask: [.titled], backing: .buffered, defer: false)
window.title = "Slate page test"; window.contentView = web; window.center()
// Out of the way of whoever is using the Mac: see-through, behind everything and deaf to the mouse. WebKit slows down a page it thinks
// nobody can see, so tell it not to look. That also keeps the readings right when another window or a full-screen app covers this one.
window.alphaValue = 0; window.ignoresMouseEvents = true; window.level = NSWindow.Level(Int(CGWindowLevelForKey(.desktopWindow))); window.collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle]
if web.responds(to: NSSelectorFromString("_setWindowOcclusionDetectionEnabled:")) { web.setValue(false, forKey: "windowOcclusionDetectionEnabled") }
var failed = 0

func check(_ name: String, _ ok: Bool, _ detail: String) { print(ok ? "ok  " : "FAIL", name, "(\(detail))"); if !ok { failed += 1 } }
func sleep(_ s: Double) async { try? await Task.sleep(nanoseconds: UInt64(s * 1e9)) }
@MainActor func js(_ s: String) async -> Any? {
    do { return try await web.callAsyncJavaScript(s, arguments: [:], in: nil, contentWorld: .page) } catch { check("the page runs without errors", false, "\(error)"); return nil }
}
/// Frames drawn per second, from now and for `s` seconds.
@MainActor func rate(_ s: Double) async -> Double {
    (await js("const n = __n, t = performance.now(); await new Promise(r => setTimeout(r, \(s * 1000))); return (__n - n) * 1000 / (performance.now() - t)") as? NSNumber)?.doubleValue ?? -1
}
@MainActor func expect(_ name: String, _ range: ClosedRange<Double>, over s: Double = 1.5) async {
    let r = await rate(s); check(name, range.contains(r), String(format: "%.0f fps, wanted %.0f to %.0f", r, range.lowerBound, range.upperBound))
}
let move = "dispatchEvent(new PointerEvent('pointermove', { clientX: 500, clientY: 300 }))"

@MainActor func run() async {
    web.load(URLRequest(url: URL(string: "http://127.0.0.1:4517/")!))
    await sleep(3)
    _ = await js(move); await expect("full speed after input", 45...1000, over: 1)
    await sleep(1.6); await expect("then about 30", 22...34)
    await sleep(4); await expect("then about 15", 10...17)
    _ = await js("slate.data(await (await fetch('cards.json')).json())"); await expect("new text does not speed it up", 10...17)
    _ = await js("const l = await (await fetch('cards.json')).json(); l[8].status = 'needs'; slate.data(l)"); await expect("a tile moving does", 45...1000, over: 1)
    _ = await js("slate.pace?.({ front: true, seen: true, saver: true }); " + move); await expect("saving power, after input", 18...34, over: 1)
    await sleep(6); await expect("saving power, at rest", 4...10)
    _ = await js("slate.pace?.({ front: false, seen: true, saver: false })"); await sleep(0.3); await expect("behind other windows", 6...10)
    _ = await js("slate.pace?.({ front: false, seen: false, saver: false })"); await sleep(0.3); await expect("hidden", 0...0, over: 1)
    _ = await js("slate.pace?.({ front: true, seen: true, saver: false })"); await expect("shown again", 45...1000, over: 1)

    let pid = (web.value(forKey: "_gpuProcessIdentifier") as? NSNumber)?.int32Value ?? 0
    guard pid > 0 else { check("found the graphics process", false, "pid \(pid)"); return }
    // Refuse the first two tries at new graphics, as macOS can while its graphics process restarts.
    // If it dies in the middle of a drawing, WebKit itself stops the page for about 5 seconds first.
    _ = await js("const p = HTMLCanvasElement.prototype, g = p.getContext; let no = 2; p.getContext = function (...a) { return no-- > 0 ? null : g.apply(this, a); }")
    kill(pid, SIGKILL)
    var plain = false
    for _ in 0..<160 where !plain { plain = await js("return document.body.classList.contains('flat')") as? Bool ?? false; await sleep(0.05) }
    check("plain tiles while the graphics are gone", plain, plain ? "shown" : "never shown")
    await sleep(2.5); _ = await js(move)
    let live = await js("const g = slate.glass(); return !!g && !g.gl.isContextLost() && g.cv.isConnected && !document.body.classList.contains('flat')") as? Bool ?? false
    check("the glass comes back", live, live ? "drawing" : "lost for good")
    if live { await expect("and moves again", 45...1000, over: 1) }
    let workspace = (try? String(contentsOfFile: "tests/workspace.js", encoding: .utf8)) ?? ""
    let passed = await js(workspace) as? Bool ?? false
    check("workspace actions", passed, "projects, drafts, reminders")
}
NSApplication.shared.setActivationPolicy(.accessory)
window.orderBack(nil)
Task { @MainActor in await run(); print(failed > 0 ? "\(failed) failed" : "all passed"); exit(failed > 0 ? 1 : 0) }
NSApplication.shared.run()
