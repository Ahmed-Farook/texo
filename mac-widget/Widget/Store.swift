import Foundation

/// Files shared with the texō app (see electron/widget.cjs):
///   state.json   written by the app: checklists and appearance
///   ops/*.json   written by the widget: one file per change, applied and then deleted by the app
/// One file per change means the two processes never write to the same file.
struct Task: Codable, Hashable {
    var id: String
    var text: String
    var checked: Bool
}

struct Checklist: Codable {
    var id: String
    var title: String
    var items: [Task]
    var isPinned: Bool?
}

struct WidgetState: Codable {
    var checklists: [Checklist] = []
    var color: String?
    var opacity: Int?
    var theme: String?

    var isIndigo: Bool { (color ?? (theme == "light" ? "parchment" : "indigo")) != "parchment" }
}

struct Op: Codable {
    var opId: String
    var op: String
    var noteId: String
    var timestamp: Double
    var itemId: String
    var itemText: String?
    var itemIndex: Int?
    var checked: Bool?
    var text: String?
}

enum Store {
    /// The real home folder: inside the sandbox, NSHomeDirectory() is the widget's own container.
    static let folder: URL = {
        let home = getpwuid(getuid()).map { String(cString: $0.pointee.pw_dir) } ?? NSHomeDirectory()
        return URL(fileURLWithPath: home).appendingPathComponent("Library/Application Support/texo-widget")
    }()
    private static var opsFolder: URL { folder.appendingPathComponent("ops") }

    /// The app's last snapshot with changes it hasn't picked up yet applied on top.
    static func load() -> WidgetState {
        // Read the ops first: the app writes state.json before it deletes them, so none can be missed
        let ops = pendingOps()
        guard let data = try? Data(contentsOf: folder.appendingPathComponent("state.json")),
              var state = try? JSONDecoder().decode(WidgetState.self, from: data) else { return WidgetState() }
        for op in ops {
            guard let i = state.checklists.firstIndex(where: { $0.id == op.noteId }) else { continue }
            state.checklists[i].items = apply(op, to: state.checklists[i].items)
        }
        return state
    }

    private static func pendingOps() -> [Op] {
        let files = (try? FileManager.default.contentsOfDirectory(at: opsFolder, includingPropertiesForKeys: nil)) ?? []
        return files.filter { $0.pathExtension == "json" }
            .compactMap { try? JSONDecoder().decode(Op.self, from: Data(contentsOf: $0)) }
            .sorted { $0.timestamp < $1.timestamp }
    }

    static func record(_ type: String, noteId: String, itemId: String, checked: Bool? = nil) throws {
        guard let list = load().checklists.first(where: { $0.id == noteId }),
              let index = list.items.firstIndex(where: { $0.id == itemId }) else { return }
        let op = Op(opId: UUID().uuidString, op: type, noteId: noteId,
                    timestamp: Date().timeIntervalSince1970 * 1000, itemId: itemId,
                    itemText: list.items[index].text, itemIndex: index, checked: checked, text: nil)
        try FileManager.default.createDirectory(at: opsFolder, withIntermediateDirectories: true)
        // Written under a name the app ignores, then renamed, so it never reads half a file
        let temp = opsFolder.appendingPathComponent("\(op.opId).tmp")
        try JSONEncoder().encode(op).write(to: temp)
        try FileManager.default.moveItem(at: temp, to: opsFolder.appendingPathComponent("\(op.opId).json"))
    }

    /// Same rules as applyOp in electron/widget.cjs and WidgetTaskOps.java
    static func apply(_ op: Op, to items: [Task]) -> [Task] {
        var list = items
        if op.op == "add" {
            if let text = op.text, !text.isEmpty, !list.contains(where: { $0.id == op.itemId }) {
                list.insert(Task(id: op.itemId, text: text, checked: false), at: 0)
            }
            return list
        }
        guard let i = list.firstIndex(where: { $0.id == op.itemId }) else { return list }
        switch op.op {
        case "toggle":
            guard let checked = op.checked, list[i].checked != checked else { return list }
            var task = list.remove(at: i)
            task.checked = checked
            list.insert(task, at: list.firstIndex(where: { $0.checked }) ?? list.count)
        case "delete":
            list.remove(at: i)
        case "edit":
            if let text = op.text, !text.isEmpty { list[i].text = text }
        default:
            break
        }
        return list
    }
}
