import Foundation

// Reads Claude's own files and turns them into cards. It never writes to any of them.

typealias JSON = [String: Any]

private let iso: ISO8601DateFormatter = {
    let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]; return f
}()
func ms(_ s: Any?) -> Double {
    guard let s = s as? String, let d = iso.date(from: s) else { return 0 }
    return d.timeIntervalSince1970 * 1000
}
func num(_ v: Any?) -> Double { (v as? NSNumber)?.doubleValue ?? 0 }

struct Msg { var text: String; var at: Double }
func put(_ m: Msg?) -> JSON? { m.map { ["text": $0.text, "at": $0.at] } }

/// The command that picks a Terminal thread up again, starting from its folder.
func resume(_ command: String, in cwd: String) -> String {
    // This gets pasted into Terminal, where control characters in a folder's name could act as key presses.
    if cwd.isEmpty || cwd.unicodeScalars.contains(where: { $0.properties.generalCategory == .control }) { return command }
    return "cd '" + cwd.replacingOccurrences(of: "'", with: "'\\''") + "' && " + command
}

// MARK: - Turning a raw transcript record into the words the person typed

enum Words {
    private static func rx(_ p: String) -> NSRegularExpression {
        try! NSRegularExpression(pattern: p, options: [.dotMatchesLineSeparators])
    }
    private static let noise = rx("<(system-reminder|local-command-[a-z]+|ide_[a-z_]+|command-message|user-prompt-submit-hook)\\b[^>]*>.*?</\\1>")
    private static let pasted = rx("<pasted_content\\b[^>]*>(.*?)</pasted_content[^>]*>")
    private static let cmdName = rx("<command-name>(.*?)</command-name>")
    private static let cmdArgs = rx("<command-args>(.*?)</command-args>")
    private static let sched = rx("<scheduled-task\\b[^>]*>(.*?)(</scheduled-task>|$)")

    private static func group(_ r: NSRegularExpression, _ s: String) -> String? {
        let n = s as NSString
        guard let m = r.firstMatch(in: s, range: NSRange(location: 0, length: n.length)), m.range(at: 1).location != NSNotFound else { return nil }
        return n.substring(with: m.range(at: 1))
    }
    private static func strip(_ r: NSRegularExpression, _ s: String, with t: String = " ") -> String {
        r.stringByReplacingMatches(in: s, range: NSRange(location: 0, length: (s as NSString).length), withTemplate: t)
    }

    static func scheduled(_ raw: String) -> String? {
        guard raw.contains("<scheduled-task"), let body = group(sched, raw) else { return nil }
        var t = body.trimmingCharacters(in: .whitespacesAndNewlines)
        // The app opens every run with a stock paragraph about running unattended.
        if t.hasPrefix("This is an automated run"), let r = t.range(of: "\n\n") { t = String(t[r.upperBound...]) }
        return clip(t)
    }

    static func clip(_ s: String) -> String {
        let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
        return t.count > 4000 ? String(t.prefix(4000)) + "…" : t
    }

    /// nil when the record holds nothing the person typed.
    static func typed(_ raw: String, images: Int) -> String? {
        var s = strip(noise, raw)
        if let name = group(cmdName, s) {
            let args = (group(cmdArgs, s) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            let quiet = ["/clear", "/mcp", "/model", "/config", "/compact", "/login", "/exit", "/permissions", "/context", "/cost"]
            if args.isEmpty && quiet.contains(name) { return nil }
            return clip(args.isEmpty ? name : "\(name) \(args)")
        }
        let own = strip(pasted, s).trimmingCharacters(in: .whitespacesAndNewlines)
        if own.isEmpty { s = group(pasted, s) ?? s } else { s = own }
        s = s.trimmingCharacters(in: .whitespacesAndNewlines)
        if s.hasPrefix("[Request interrupted") || s.hasPrefix("<") { return nil }
        if s.isEmpty { return images > 0 ? (images == 1 ? "Sent an image" : "Sent \(images) images") : nil }
        return clip(s)
    }

    static func text(of content: Any?) -> (String, Int) {
        if let s = content as? String { return (s, 0) }
        guard let blocks = content as? [JSON] else { return ("", 0) }
        var parts: [String] = [], images = 0
        for b in blocks {
            switch b["type"] as? String {
            case "text": parts.append(b["text"] as? String ?? "")
            case "image": images += 1
            default: break
            }
        }
        return (parts.joined(separator: "\n"), images)
    }
}

// MARK: - A file of JSON lines, read once and then only as it grows

class LineReader {
    let path: String
    private var offset = 0
    private var inode: UInt64 = 0
    private(set) var changedAt: Double = 0

    init(path: String) { self.path = path }

    /// Forget everything: the file was replaced.
    func reset() {}
    func line(_ p: UnsafeRawPointer, _ n: Int) {}
    /// Called after the new lines, while they can still be read.
    func finish() {}

    /// Returns true when something was read.
    @discardableResult func update() -> Bool {
        var st = stat()
        guard stat(path, &st) == 0 else { return false }
        let size = Int(st.st_size); changedAt = Double(st.st_mtimespec.tv_sec) * 1000
        if st.st_ino != inode || size < offset { offset = 0; inode = st.st_ino; reset() }
        guard size > offset else { return false }
        let fd = open(path, O_RDONLY); guard fd >= 0 else { return false }
        defer { close(fd) }
        let page = Int(getpagesize()), base = offset / page * page, len = size - base
        guard let map = mmap(nil, len, PROT_READ, MAP_PRIVATE, fd, off_t(base)), map != MAP_FAILED else { return false }
        defer { munmap(map, len) }

        var cur = UnsafeRawPointer(map) + (offset - base)
        let end = UnsafeRawPointer(map) + len
        while cur < end {
            guard let nl = memchr(cur, 10, end - cur) else { break }      // an unfinished last line waits for next time
            let n = UnsafeRawPointer(nl) - cur
            if n > 20 { line(cur, n) }
            cur += n + 1
        }
        finish()
        offset = base + (cur - UnsafeRawPointer(map))
        return true
    }

    final func has(_ p: UnsafeRawPointer, _ n: Int, _ k: [UInt8]) -> Bool { memmem(p, n, k, k.count) != nil }
    final func parse(_ p: UnsafeRawPointer, _ n: Int) -> JSON? {
        let d = Data(bytesNoCopy: UnsafeMutableRawPointer(mutating: p), count: n, deallocator: .none)
        return (try? JSONSerialization.jsonObject(with: d)) as? JSON
    }
}

// MARK: - One Claude transcript

final class Transcript: LineReader {
    private(set) var first: Msg?, last: Msg?, brief: Msg?
    private(set) var count = 0
    private(set) var lastAssistant: Double = 0
    private(set) var title = "", cwd = ""
    private var tail: (UnsafeRawPointer, Int)?

    private static let kUser = Array("\"type\":\"user\"".utf8)
    private static let kQueued = Array("\"queued_command\"".utf8)
    private static let kAssistant = Array("\"type\":\"assistant\"".utf8)
    private static let kResult = Array("\"type\":\"tool_result\"".utf8)
    private static let kTitle = Array("Title\":".utf8)

    override func reset() { first = nil; last = nil; brief = nil; count = 0; lastAssistant = 0 }
    override func finish() {
        if let (p, n) = tail, let d = parse(p, n) { lastAssistant = max(lastAssistant, ms(d["timestamp"])) }
        tail = nil
    }

    /// A record names its type before a person's message and after an agent's, so only the ends of a line need
    /// searching. Lines run to megabytes; this is what makes the first read quick.
    override func line(_ p: UnsafeRawPointer, _ n: Int) {
        let head = min(n, 2000), foot = min(n, 4000)
        if has(p, head, Self.kUser) || has(p + (n - foot), foot, Self.kUser) {
            if has(p, n, Self.kResult) { return }
            guard let d = parse(p, n), d["type"] as? String == "user" else { return }
            user(d)
        } else if has(p + (n - foot), foot, Self.kAssistant) || has(p, head, Self.kAssistant) {
            tail = (p, n)
        } else if has(p, head, Self.kQueued) {
            // Sent while Claude was still working: kept as an attachment, not as a user record.
            guard let d = parse(p, n), let a = d["attachment"] as? JSON, a["type"] as? String == "queued_command",
                  (a["origin"] as? JSON)?["kind"] as? String == "human", a["isMeta"] as? Bool != true else { return }
            let (t, imgs) = Words.text(of: a["prompt"])
            add(t, imgs, ms(a["timestamp"] ?? d["timestamp"]))
        } else if n < 4000, has(p, n, Self.kTitle), let d = parse(p, n), let t = (d["customTitle"] ?? d["aiTitle"]) as? String, !t.isEmpty {
            title = t
        }
    }

    private func user(_ d: JSON) {
        if d["isSidechain"] as? Bool == true || d["isCompactSummary"] as? Bool == true { return }
        let (t, imgs) = Words.text(of: (d["message"] as? JSON)?["content"])
        let at = ms(d["timestamp"])
        if cwd.isEmpty { cwd = d["cwd"] as? String ?? "" }
        if let s = Words.scheduled(t) { if brief == nil { brief = Msg(text: s, at: at) }; return }
        if d["isMeta"] as? Bool == true { return }
        if let o = (d["origin"] as? JSON)?["kind"] as? String, o != "human" { return }
        let turn = (d["turnOrigin"] as? JSON)?["kind"] as? String ?? d["turnOrigin"] as? String
        if turn == "auto_continuation" || turn == "sdk" { return }
        add(t, imgs, at)
    }

    private func add(_ raw: String, _ images: Int, _ at: Double) {
        guard let t = Words.typed(raw, images: images) else { return }
        let m = Msg(text: t, at: at)
        if first == nil { first = m }
        if last == nil || at >= last!.at { last = m }
        count += 1
    }
}

// MARK: - Approval requests that nobody has answered yet

final class Approvals {
    private let dir = NSHomeDirectory() + "/Library/Logs/Claude"
    private var offset: UInt64 = 0, inode: UInt64 = 0
    private(set) var open: [String: (session: String, tool: String, at: Double)] = [:]
    private let day: DateFormatter = {
        let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "yyyy-MM-dd HH:mm:ss"; return f
    }()

    func update() {
        let main = dir + "/main.log"
        var st = stat(); guard stat(main, &st) == 0 else { return }
        if inode == 0 { feed(dir + "/main1.log", from: 0) }
        else if st.st_ino != inode { feed(dir + "/main1.log", from: offset); offset = 0 }   // the log rolled over
        inode = st.st_ino
        if UInt64(st.st_size) < offset { offset = 0 }
        offset = feed(main, from: offset)
    }

    @discardableResult private func feed(_ path: String, from: UInt64) -> UInt64 {
        guard let h = FileHandle(forReadingAtPath: path) else { return from }
        defer { try? h.close() }
        try? h.seek(toOffset: from)
        guard let data = try? h.readToEnd(), !data.isEmpty, let cut = data.lastIndex(of: 10) else { return from }
        let body = data[data.startIndex...cut]
        for raw in body.split(separator: 10) {
            guard raw.count > 60, raw.count < 600 else { continue }
            let s = String(decoding: raw, as: UTF8.self)
            if let r = s.range(of: "Emitted tool permission request ") {
                // "<id> for <tool> in session <local id>"
                let w = s[r.upperBound...].split(separator: " ")
                if w.count >= 6 { open[String(w[0])] = (String(w[5]), String(w[2]), (day.date(from: String(s.prefix(19)))?.timeIntervalSince1970 ?? 0) * 1000) }
            } else if let r = s.range(of: "Received permission response for ") {
                open[String(s[r.upperBound...].prefix(36))] = nil
            }
        }
        return from + UInt64(body.count)
    }
}

// MARK: - Everything together

final class Engine {
    private let home = NSHomeDirectory()
    private var records: [String: (mtime: Double, json: JSON)] = [:]
    private var transcripts: [String: Transcript] = [:]
    private var paths: [String: String] = [:]
    private var missed = Set<String>(), looked = Date.distantPast
    private var lone: [String: String] = [:], swept = Date.distantPast, origin: [String: Bool] = [:]
    private let approvals = Approvals(), codex = Codex()

    var watched: [String] {
        [home + "/.claude/sessions", home + "/.claude/projects",
         home + "/Library/Application Support/Claude/claude-code-sessions", home + "/Library/Logs/Claude", codex.watched]
    }

    private func ls(_ p: String) -> [String] { (try? FileManager.default.contentsOfDirectory(atPath: p)) ?? [] }

    private func loadRecords() -> [JSON] {
        let root = home + "/Library/Application Support/Claude/claude-code-sessions"
        var seen = Set<String>(), out: [JSON] = []
        for a in ls(root) { for b in ls("\(root)/\(a)") { for f in ls("\(root)/\(a)/\(b)") where f.hasPrefix("local_") && f.hasSuffix(".json") {
            let p = "\(root)/\(a)/\(b)/\(f)"
            var st = stat(); guard stat(p, &st) == 0 else { continue }
            seen.insert(p)
            let m = Double(st.st_mtimespec.tv_sec) + Double(st.st_mtimespec.tv_nsec) / 1e9
            if records[p]?.mtime != m, let d = FileManager.default.contents(atPath: p),
               let j = (try? JSONSerialization.jsonObject(with: d)) as? JSON {
                let keep = ["sessionId", "cliSessionId", "priorCliSessionIds", "cwd", "originCwd", "createdAt", "lastActivityAt", "lastFocusedAt",
                            "lastTurnEdgeAt", "isArchived", "title", "model", "scheduledTaskId", "postTurnSummary", "turnWrapUp", "error", "errorAt", "prs"]
                records[p] = (m, j.filter { keep.contains($0.key) })
            }
            if let j = records[p]?.json { out.append(j) }
        } } }
        records = records.filter { seen.contains($0.key) }
        return out
    }

    private func loadLive() -> [String: JSON] {
        var out: [String: JSON] = [:]
        let dir = home + "/.claude/sessions"
        for f in ls(dir) where f.hasSuffix(".json") {
            guard let d = FileManager.default.contents(atPath: "\(dir)/\(f)"),
                  let j = (try? JSONSerialization.jsonObject(with: d)) as? JSON else { continue }
            let pid = pid_t(num(j["pid"]))
            guard pid > 0, kill(pid, 0) == 0 || errno == EPERM else { continue }
            out[(j["hostSessionId"] as? String) ?? (j["sessionId"] as? String) ?? f] = j
        }
        return out
    }

    private func findTranscripts(_ ids: Set<String>) {
        // Some old threads have no transcript left; do not hunt for the same ones on every pass.
        let gone = ids.filter { paths[$0] == nil }
        guard !gone.isEmpty, gone != missed || Date().timeIntervalSince(looked) > 30 else { return }
        defer { missed = ids.filter { paths[$0] == nil }; looked = Date() }
        let root = home + "/.claude/projects"
        for d in ls(root) { for f in ls("\(root)/\(d)") where f.hasSuffix(".jsonl") {
            let id = String(f.dropLast(6)); if ids.contains(id) { paths[id] = "\(root)/\(d)/\(f)" }
        } }
    }

    /// Sessions started in Terminal or an editor leave a transcript but no record from the desktop app.
    /// Looks back 30 days, newest first.
    private func sweep() {
        guard Date().timeIntervalSince(swept) > 15 else { return }
        swept = Date()
        let root = home + "/.claude/projects", since = Int(Date().timeIntervalSince1970) - 30 * 86400
        var found: [(id: String, path: String, at: Int)] = []
        for d in ls(root) { for f in ls("\(root)/\(d)") where f.hasSuffix(".jsonl") {
            let p = "\(root)/\(d)/\(f)"
            var st = stat(); guard stat(p, &st) == 0, st.st_mtimespec.tv_sec > since else { continue }
            found.append((String(f.dropLast(6)), p, st.st_mtimespec.tv_sec))
        } }
        let own = found.filter { byHand($0.id, $0.path) }.sorted { $0.at > $1.at }.prefix(300)
        lone = Dictionary(own.map { ($0.id, $0.path) }, uniquingKeysWith: { a, _ in a })
    }

    /// True for sessions a person typed into. Scripts and the desktop app mark theirs differently.
    private func byHand(_ id: String, _ path: String) -> Bool {
        if let known = origin[id] { return known }
        guard let h = FileHandle(forReadingAtPath: path), let d = try? h.read(upToCount: 262_144) else { return false }
        try? h.close()
        let s = String(decoding: d, as: UTF8.self)
        guard let r = s.range(of: "\"entrypoint\":\"") else { return false }        // nothing typed yet: look again later
        let name = s[r.upperBound...].prefix { $0 != "\"" }
        origin[id] = name == "cli" || name == "claude-vscode"
        return origin[id]!
    }

    private func wants(_ tool: String) -> String {
        switch tool {
        case "AskUserQuestion": return "Asked you a question"
        case "ExitPlanMode": return "Has a plan for you to approve"
        case "Bash": return "Wants to run a command"
        case "Edit", "Write", "NotebookEdit": return "Wants to edit a file"
        case "WebFetch", "WebSearch": return "Wants to look something up"
        case "Workflow", "Agent": return "Wants to start other agents"
        case let t where t.hasSuffix("change_directory") || t.hasSuffix("request_directory"): return "Wants to open a folder"
        case let t where t.hasSuffix("propose_branch"): return "Wants to pick a branch"
        case let t where t.hasPrefix("mcp__"):
            let name = t.components(separatedBy: "__").last ?? t
            return "Wants to use " + name.replacingOccurrences(of: "_", with: " ")
        default: return "Wants to use \(tool)"
        }
    }

    func snapshot() -> [JSON] {
        let every = loadRecords(), recs = every.filter { $0["isArchived"] as? Bool != true }
        let live = loadLive()
        approvals.update()

        var need = Set<String>()
        for r in recs { for id in cliIds(r) { need.insert(id) } }
        for (_, l) in live where l["hostSessionId"] == nil { if let s = l["sessionId"] as? String { need.insert(s) } }
        findTranscripts(need)
        sweep()
        let known = Set(every.flatMap { cliIds($0) })
        for (id, p) in lone where !known.contains(id) { need.insert(id); paths[id] = p }
        let todo = need.compactMap { id -> Transcript? in
            guard let p = paths[id] else { return nil }
            if transcripts[id] == nil { transcripts[id] = Transcript(path: p) }
            return transcripts[id]
        }
        DispatchQueue.concurrentPerform(iterations: todo.count) { i in autoreleasepool { _ = todo[i].update() } }

        let now = Date().timeIntervalSince1970 * 1000
        var cards = recs.map { card($0, live[$0["sessionId"] as? String ?? ""], now) }
        let open = live.filter { $0.value["hostSessionId"] == nil && $0.value["kind"] as? String == "interactive" }
        for id in Set(open.keys).union(lone.keys) where !known.contains(id) {
            if let c = terminal(id, open[id]) { cards.append(c) }
        }
        return codex.cards() + stack(cards.filter { $0["first"] != nil || $0["status"] as? String == "working" || $0["status"] as? String == "needs" })
    }

    private func cliIds(_ r: JSON) -> [String] {
        ((r["priorCliSessionIds"] as? [String]) ?? []) + [r["cliSessionId"] as? String].compactMap { $0 }
    }

    private func folder(_ cwd: String) -> String {
        if cwd.contains("/scratch-workspaces/") { return "" }
        return (cwd as NSString).lastPathComponent
    }

    private func card(_ r: JSON, _ live: JSON?, _ now: Double) -> JSON {
        let id = r["sessionId"] as? String ?? "", ts = cliIds(r).compactMap { transcripts[$0] }
        let first = ts.compactMap { $0.first }.min { $0.at < $1.at }, last = ts.compactMap { $0.last }.max { $0.at < $1.at }
        let brief = ts.compactMap { $0.brief }.min { $0.at < $1.at }
        let count = ts.reduce(0) { $0 + $1.count }
        let spoke = ts.map { $0.lastAssistant }.max() ?? 0
        let edge = num(r["lastTurnEdgeAt"]), focus = num(r["lastFocusedAt"]), moved = max(edge, last?.at ?? 0, spoke)
        let active = moved > 0 ? moved : num(r["lastActivityAt"])      // relaunching Claude touches lastActivityAt on old threads
        let sum = r["postTurnSummary"] as? JSON, wrap = r["turnWrapUp"] as? JSON
        let cat = sum?["status_category"] as? String ?? "", ask = (sum?["needs_action"] as? String ?? "").replacingOccurrences(of: "**", with: "")
        let started = num(live?["startedAt"]), mode = live?["status"] as? String
        let lastHuman = last?.at ?? 0

        var status = "idle", since = max(edge, lastHuman), note = ""
        let pending = approvals.open.values.filter { p in
            p.session == id && live != nil && p.at >= started - 2000 && edge < p.at && lastHuman < p.at + 1000 && spoke < p.at + 5000
                && !(mode == "idle" && num(live?["statusUpdatedAt"]) > p.at + 1000)
        }.max { $0.at < $1.at }

        if let p = pending { status = "needs"; since = p.at; note = wants(p.tool) }
        else if let m = mode, m != "idle" {
            if m.contains("wait") { status = "needs"; note = "Waiting for your answer" } else { status = "working" }
            since = max(num(live?["promptedAt"]), num(live?["statusUpdatedAt"]))
        } else if let e = r["error"] as? String, !e.isEmpty, num(r["errorAt"]) + 5000 >= edge, now - active < 7 * 864e5 {
            status = "failed"; note = e.components(separatedBy: "\n")[0]
        } else if (cat == "blocked" || cat == "need_input") && lastHuman <= edge && now - active < 7 * 864e5 {
            status = "needs"; note = ask.isEmpty ? (sum?["status_detail"] as? String ?? "Waiting for your reply") : ask
        } else if edge > focus && edge - lastHuman > 180_000 { status = "done" }      // it ended while you were elsewhere

        let cwd = r["cwd"] as? String ?? r["originCwd"] as? String ?? ""
        var c: JSON = ["id": id, "title": r["title"] as? String ?? "Untitled", "status": status, "since": since, "note": note,
                       "count": count, "active": active, "created": num(r["createdAt"]), "model": r["model"] as? String ?? "",
                       "project": cwd, "folder": folder(cwd),
                       "detail": sum?["status_detail"] as? String ?? "", "recap": wrap?["description"] as? String ?? "",
                       "link": "claude://claude.ai/epitaxy/\(id)"]
        c["first"] = put(first ?? brief); c["last"] = put(last)
        if first == nil && brief != nil { c["auto"] = true }
        if let s = r["scheduledTaskId"] as? String { c["task"] = s; c["brief"] = put(brief) }
        if let pr = (r["prs"] as? [JSON])?.last, let n = pr["number"] ?? pr["prNumber"] { c["pr"] = "\(n)" }
        return c
    }

    /// A session in Terminal or an editor. `l` is its running process, if it has one.
    private func terminal(_ id: String, _ l: JSON?) -> JSON? {
        guard let t = transcripts[id], let first = t.first else { return nil }
        let mode = l?["status"] as? String ?? "idle", cwd = l?["cwd"] as? String ?? t.cwd
        let status = mode == "idle" ? "idle" : (mode.contains("wait") ? "needs" : "working"), active = max(t.last?.at ?? 0, t.lastAssistant)
        let name = [l?["name"] as? String ?? "", t.title].first { !$0.isEmpty } ?? String(first.text.split(separator: "\n").first ?? "").prefix(60).description
        var c: JSON = ["id": id, "title": name, "status": status, "since": max(num(l?["statusUpdatedAt"]), active), "note": status == "needs" ? "Waiting in Terminal" : "",
                       "count": t.count, "active": active, "created": first.at, "model": "", "project": cwd, "folder": folder(cwd), "detail": "", "recap": "", "link": "", "terminal": true]
        c["first"] = put(first); c["last"] = put(t.last)
        if l == nil, id.range(of: "^[0-9A-Za-z-]+$", options: .regularExpression) != nil {
            c["resume"] = resume("claude --resume " + id, in: cwd)
        }
        return c
    }

    /// Runs of one scheduled task share a card, so a daily job is one tile and not thirty.
    private func stack(_ cards: [JSON]) -> [JSON] {
        let rank = ["needs": 0, "failed": 1, "working": 2, "done": 3, "idle": 4]
        var groups: [String: [JSON]] = [:], out: [JSON] = []
        for c in cards { if let t = c["task"] as? String { groups[t, default: []].append(c) } else { out.append(c) } }
        for (task, g) in groups {
            let runs = g.sorted { num($0["created"]) > num($1["created"]) }
            // A run that needs you or is still going speaks for the task; otherwise the latest one does.
            var top = runs.filter { rank[$0["status"] as! String]! < 3 }.min { rank[$0["status"] as! String]! < rank[$1["status"] as! String]! } ?? runs[0]
            top["runs"] = runs.map { ["id": $0["id"]!, "status": $0["status"]!, "at": $0["created"]!, "text": ($0["recap"] as! String).isEmpty ? $0["detail"]! : $0["recap"]!, "link": $0["link"]!] }
            top["open"] = top["id"]; top["id"] = "task:" + task
            if let b = runs.compactMap({ $0["brief"] }).first { top["first"] = b; top["auto"] = true }
            top["last"] = runs.compactMap { $0["last"] as? JSON }.max { num($0["at"]) < num($1["at"]) }
            top["brief"] = nil
            out.append(top)
        }
        return out
    }
}
