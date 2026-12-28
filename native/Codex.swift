import Foundation
import SQLite3

// Reads OpenAI Codex's own files and turns them into cards. It never writes to any of them.

/// One of Codex's databases, opened so that nothing is written, not even SQLite's own side files.
private final class Database {
    private var db: OpaquePointer?

    init?(_ path: String) {
        let safe = path.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? path, fm = FileManager.default
        // Side files mean Codex has it open. Without them the file is complete by itself, and SQLite must not make new ones.
        let busy = fm.fileExists(atPath: path + "-wal") && fm.fileExists(atPath: path + "-shm")
        guard fm.fileExists(atPath: path),
              sqlite3_open_v2("file:\(safe)?" + (busy ? "mode=ro&readonly_shm=1" : "immutable=1"), &db, SQLITE_OPEN_READONLY | SQLITE_OPEN_URI, nil) == SQLITE_OK else { sqlite3_close(db); return nil }
        sqlite3_busy_timeout(db, 200)
    }
    deinit { sqlite3_close(db) }

    /// nil when the question could not be answered, for example after Codex changed a table.
    func rows(_ sql: String, _ value: String? = nil) -> [JSON]? {
        var q: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &q, nil) == SQLITE_OK else { return nil }
        defer { sqlite3_finalize(q) }
        if let value { sqlite3_bind_text(q, 1, value, -1, unsafeBitCast(-1, to: sqlite3_destructor_type.self)) }
        var out: [JSON] = []
        while true {
            switch sqlite3_step(q) {
            case SQLITE_ROW:
                var r: JSON = [:]
                for i in 0..<sqlite3_column_count(q) {
                    let name = String(cString: sqlite3_column_name(q, i))
                    switch sqlite3_column_type(q, i) {
                    case SQLITE_INTEGER: r[name] = NSNumber(value: sqlite3_column_int64(q, i))
                    case SQLITE_TEXT: r[name] = String(cString: sqlite3_column_text(q, i))
                    default: break
                    }
                }
                out.append(r)
            case SQLITE_DONE: return out
            default: return nil
            }
        }
    }
}

/// What the person said in one Codex thread, and how its latest turn went.
private struct Talk {
    var first: Msg?, last: Msg?, count = 0
    var started = 0.0, ended = 0.0, failure = "", answer = ""
    var waiting: [String: String] = [:]       // questions nobody has answered yet, by call

    mutating func said(_ raw: String, _ images: Int, _ at: Double) {
        // Attached files are listed first, then the words themselves.
        let own = raw.range(of: "## My request for Codex:").map { String(raw[$0.upperBound...]) } ?? raw
        guard let t = Words.typed(own, images: images) else { return }
        if let l = last, l.text == t, abs(l.at - at) < 5000 { return }       // some versions record a message twice
        let m = Msg(text: t, at: at)
        if first == nil { first = m }
        last = m; count += 1
    }
    static func words(_ content: Any?) -> (String, Int) {
        let blocks = content as? [JSON] ?? []
        return (blocks.compactMap { $0["text"] as? String }.joined(separator: "\n"), blocks.filter { ($0["type"] as? String ?? "").contains("image") }.count)
    }
}

/// A thread's file while Codex still keeps it as plain text. Read once and then only as it grows.
private final class Rollout: LineReader {
    private(set) var talk = Talk()
    private static let marks = ["\"UserMessage\"", "\"user_message\"", "\"task_started\"", "\"turn_started\"", "\"task_complete\"", "\"turn_complete\"", "\"turn_aborted\"",
                                "\"type\":\"error\"", "\"function_call\"", "\"function_call_output\""].map { Array($0.utf8) }
    private static let asks = ["request_user_input": "Asked you a question", "request_permissions": "Wants your permission"]

    override func reset() { talk = Talk() }
    override func line(_ p: UnsafeRawPointer, _ n: Int) {
        let head = min(n, 600)
        guard Self.marks.contains(where: { has(p, head, $0) }), let d = parse(p, n), let x = d["payload"] as? JSON else { return }
        let at = ms(d["timestamp"])
        switch x["type"] as? String {
        case "item_completed":
            guard let item = x["item"] as? JSON, item["type"] as? String == "UserMessage" else { return }
            let (t, images) = Talk.words(item["content"]); talk.said(t, images, at)
        case "user_message": talk.said(x["message"] as? String ?? "", (x["images"] as? [Any] ?? []).count + (x["local_images"] as? [Any] ?? []).count, at)
        case "task_started", "turn_started": talk.started = at; talk.failure = ""; talk.waiting = [:]
        case "task_complete", "turn_complete": talk.ended = at; talk.waiting = [:]; talk.answer = x["last_agent_message"] as? String ?? ""
        case "turn_aborted": talk.ended = at; talk.waiting = [:]; talk.answer = ""
        case "error": talk.failure = x["message"] as? String ?? "Codex hit an error"
        case "function_call": if let id = x["call_id"] as? String, let ask = Self.asks[x["name"] as? String ?? ""] { talk.waiting[id] = ask }
        case "function_call_output": if let id = x["call_id"] as? String { talk.waiting[id] = nil }
        default: break
        }
    }
}

final class Codex {
    private let root = NSHomeDirectory() + "/.codex"
    private var threads: [JSON] = [], unread = Set<String>(), stamps: [String: String] = [:]
    private var rollouts: [String: Rollout] = [:], old: [String: (updated: Double, talk: Talk)] = [:]

    var watched: String { root + "/sessions" }

    func cards() -> [JSON] {
        loadThreads(); loadUnread()
        let live = threads.compactMap { t -> Rollout? in
            guard let id = t["id"] as? String, let p = t["rollout_path"] as? String, FileManager.default.fileExists(atPath: p) else { return nil }
            if rollouts[id]?.path != p { rollouts[id] = Rollout(path: p) }
            return rollouts[id]
        }
        DispatchQueue.concurrentPerform(iterations: live.count) { i in autoreleasepool { _ = live[i].update() } }
        let born = oldestProcess(), now = Date().timeIntervalSince1970 * 1000
        return threads.compactMap { card($0, born, now) }
    }

    /// True when a database or its side file changed since the last look.
    private func changed(_ path: String) -> Bool {
        let s = [path, path + "-wal"].map { p -> String in var st = stat(); return stat(p, &st) == 0 ? "\(st.st_ino) \(st.st_size) \(st.st_mtimespec.tv_sec).\(st.st_mtimespec.tv_nsec)" : "" }.joined(separator: "|")
        defer { stamps[path] = s }
        return stamps[path] != s
    }

    private func loadThreads() {
        // The number in the name goes up when Codex changes the layout.
        let names = ((try? FileManager.default.contentsOfDirectory(atPath: root)) ?? []).filter { $0.hasPrefix("state_") && $0.hasSuffix(".sqlite") }
        guard let name = names.max(by: { $0.compare($1, options: .numeric) == .orderedAscending }) else { threads = []; return }
        let path = root + "/" + name
        guard changed(path) else { return }
        // Threads that other agents or scripts started have another source, and are left out.
        guard let found = Database(path)?.rows("SELECT * FROM threads WHERE archived = 0 AND source IN ('vscode', 'cli') ORDER BY updated_at DESC LIMIT 300") else { stamps[path] = nil; return }
        threads = found
        let ids = Set(found.compactMap { $0["id"] as? String })
        rollouts = rollouts.filter { ids.contains($0.key) }; old = old.filter { ids.contains($0.key) }
    }

    /// Codex keeps its own list of threads that finished and were not opened since.
    private func loadUnread() {
        let path = root + "/.codex-global-state.sqlite", key = "electron-thread-read-state-v1"
        guard changed(path) else { return }
        guard let rows = Database(path)?.rows("SELECT value FROM settings WHERE key = ?", key) else { stamps[path] = nil; return }
        unread = []
        for r in rows {
            guard let s = r["value"] as? String, let j = (try? JSONSerialization.jsonObject(with: Data(s.utf8))) as? JSON else { continue }
            for hosts in (j["unreadByIdentity"] as? [String: JSON] ?? [:]).values { for ids in hosts.values { unread.formUnion(ids as? [String] ?? []) } }
        }
    }

    /// Codex compresses the files of older threads. Their messages are still in its history database.
    private func history(_ id: String, _ updated: Double) -> Talk {
        if let o = old[id], o.updated == updated { return o.talk }
        var talk = Talk()
        guard let db = Database(root + "/thread_history_1.sqlite"),
              let items = db.rows("SELECT item_json, created_at_ms FROM thread_items WHERE thread_id = ? AND item_type = 'userMessage' ORDER BY rollout_ordinal", id) else { return talk }
        func json(_ v: Any?) -> JSON? { (v as? String).flatMap { try? JSONSerialization.jsonObject(with: Data($0.utf8)) as? JSON } }
        for i in items { let (t, images) = Talk.words(json(i["item_json"])?["content"]); talk.said(t, images, num(i["created_at_ms"])) }
        if let turn = db.rows("""
            SELECT t.status, t.error_json, t.started_at, t.completed_at, i.item_json FROM thread_turns t
            LEFT JOIN thread_items i ON i.thread_id = t.thread_id AND i.turn_id = t.turn_id AND i.item_id = t.final_agent_item_id
            WHERE t.thread_id = ? ORDER BY t.rollout_ordinal DESC LIMIT 1
            """, id)?.first {
            talk.started = num(turn["started_at"]) * 1000; talk.ended = max(num(turn["completed_at"]) * 1000, talk.started)
            talk.answer = json(turn["item_json"])?["text"] as? String ?? ""
            if turn["status"] as? String == "failed" { talk.failure = json(turn["error_json"])?["message"] as? String ?? "Codex hit an error" }
        }
        old[id] = (updated, talk)
        return talk
    }

    /// When the longest-running Codex process started. A turn that began before that lost its process and is not running.
    private func oldestProcess() -> Double {
        var pids = [pid_t](repeating: 0, count: 8192), oldest = Double.infinity
        let n = min(Int(proc_listallpids(&pids, Int32(pids.count * MemoryLayout<pid_t>.size))), pids.count)
        for pid in pids.prefix(max(n, 0)) where pid > 0 {
            var info = proc_bsdinfo(); let size = Int32(MemoryLayout<proc_bsdinfo>.size)
            guard proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &info, size) == size else { continue }
            let name = withUnsafeBytes(of: info.pbi_comm) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) }
            if name == "codex" { oldest = min(oldest, Double(info.pbi_start_tvsec) * 1000) }
        }
        return oldest
    }

    private func card(_ t: JSON, _ born: Double, _ now: Double) -> JSON? {
        guard let id = t["id"] as? String, id.range(of: "^[0-9A-Fa-f-]+\\z", options: .regularExpression) != nil else { return nil }
        let created = num(t["created_at"]) * 1000, updated = num(t["updated_at"]) * 1000
        var talk = rollouts[id].map { $0.talk } ?? history(id, updated)
        if talk.first == nil { talk.said(t["first_user_message"] as? String ?? "", 0, created) }
        guard let first = talk.first, let last = talk.last else { return nil }

        let moved = max(talk.ended, talk.started, last.at), running = talk.started > talk.ended && talk.started >= born && now - (rollouts[id]?.changedAt ?? 0) < 3 * 36e5
        var status = "idle", since = moved, note = ""
        if running, let ask = talk.waiting.values.first { status = "needs"; note = ask }
        else if running { status = "working"; since = talk.started }
        else if !talk.failure.isEmpty && now - moved < 7 * 864e5 { status = "failed"; note = talk.failure.components(separatedBy: "\n")[0] }
        else if unread.contains(id) { status = "done" }

        let given = [t["name"], t["title"]].compactMap { ($0 as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) }.first { !$0.isEmpty } ?? first.text
        let cwd = t["cwd"] as? String ?? "", cli = t["source"] as? String == "cli"
        var c: JSON = ["id": "codex:" + id, "app": "codex", "title": String((given.components(separatedBy: "\n")[0]).prefix(80)), "status": status, "since": since, "note": note,
                       "count": talk.count, "active": moved, "created": created, "model": t["model"] as? String ?? "", "project": cwd, "folder": folder(cwd),
                       "detail": "", "recap": Words.clip(talk.answer), "link": cli ? "" : "codex://threads/" + id, "first": put(first)!, "last": put(last)!]
        if cli { c["terminal"] = true; if !running { c["resume"] = resume("codex resume " + id, in: cwd) } }
        return c
    }

    private func folder(_ cwd: String) -> String {
        cwd.contains("/Documents/Codex/") ? "" : (cwd as NSString).lastPathComponent       // folders Codex makes for threads without a project
    }
}
