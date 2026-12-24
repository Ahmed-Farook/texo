import AppIntents
import WidgetKit

struct ChecklistEntity: AppEntity {
    static var typeDisplayRepresentation: TypeDisplayRepresentation = "Checklist"
    static var defaultQuery = ChecklistQuery()
    var id: String
    var title: String
    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(title)") }
}

struct ChecklistQuery: EntityQuery {
    private func all() -> [ChecklistEntity] {
        Store.load().checklists.map { ChecklistEntity(id: $0.id, title: $0.title) }
    }
    func entities(for identifiers: [String]) async throws -> [ChecklistEntity] {
        all().filter { identifiers.contains($0.id) }
    }
    func suggestedEntities() async throws -> [ChecklistEntity] { all() }
}

struct ChooseChecklist: WidgetConfigurationIntent {
    static var title: LocalizedStringResource = "Checklist"
    static var description = IntentDescription("Choose the checklist to show.")
    @Parameter(title: "Checklist") var checklist: ChecklistEntity?
}

struct ToggleTask: AppIntent {
    static var title: LocalizedStringResource = "Complete Task"
    static var isDiscoverable = false
    @Parameter(title: "Checklist") var noteId: String
    @Parameter(title: "Task") var itemId: String
    @Parameter(title: "Done") var checked: Bool
    init() {}
    init(noteId: String, itemId: String, checked: Bool) {
        self.noteId = noteId
        self.itemId = itemId
        self.checked = checked
    }
    func perform() async throws -> some IntentResult {
        try Store.record("toggle", noteId: noteId, itemId: itemId, checked: checked)
        return .result()
    }
}

struct DeleteTask: AppIntent {
    static var title: LocalizedStringResource = "Delete Task"
    static var isDiscoverable = false
    @Parameter(title: "Checklist") var noteId: String
    @Parameter(title: "Task") var itemId: String
    init() {}
    init(noteId: String, itemId: String) {
        self.noteId = noteId
        self.itemId = itemId
    }
    func perform() async throws -> some IntentResult {
        try Store.record("delete", noteId: noteId, itemId: itemId)
        return .result()
    }
}

/// macOS widgets can't scroll, so long checklists are split into pages.
struct ShowPage: AppIntent {
    static var title: LocalizedStringResource = "Show Page"
    static var isDiscoverable = false
    @Parameter(title: "Key") var key: String
    @Parameter(title: "Page") var page: Int
    init() {}
    init(key: String, page: Int) {
        self.key = key
        self.page = page
    }
    func perform() async throws -> some IntentResult {
        UserDefaults.standard.set(page, forKey: key)
        return .result()
    }
}
