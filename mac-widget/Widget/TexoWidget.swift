import AppKit
import SwiftUI
import WidgetKit

struct Entry: TimelineEntry {
    var date = Date()
    var state: WidgetState
    var checklist: Checklist?
    var isMissing = false
    var pageKey = ""
    var page = 0
}

struct Provider: AppIntentTimelineProvider {
    static let sample = Checklist(id: "sample", title: "To-Do List", items: [
        Task(id: "1", text: "Plan the week", checked: false),
        Task(id: "2", text: "Call home", checked: false),
        Task(id: "3", text: "Buy groceries", checked: true),
    ])

    func placeholder(in context: Context) -> Entry { Entry(state: WidgetState(), checklist: Self.sample) }

    func snapshot(for intent: ChooseChecklist, in context: Context) async -> Entry {
        let entry = entry(for: intent, in: context)
        return context.isPreview && entry.checklist == nil ? placeholder(in: context) : entry
    }

    func timeline(for intent: ChooseChecklist, in context: Context) async -> Timeline<Entry> {
        // The app asks for a reload whenever something changes
        Timeline(entries: [entry(for: intent, in: context)], policy: .never)
    }

    private func entry(for intent: ChooseChecklist, in context: Context) -> Entry {
        let state = Store.load()
        let chosen = intent.checklist
        let list = chosen.map { c in state.checklists.first { $0.id == c.id } }
            ?? (state.checklists.first { $0.isPinned == true } ?? state.checklists.first)
        let key = "page-\(context.family.rawValue)-\(list?.id ?? "")"
        return Entry(state: state, checklist: list, isMissing: chosen != nil && list == nil,
                     pageKey: key, page: UserDefaults.standard.integer(forKey: key))
    }
}

extension Color {
    init(hex: UInt32) {
        self.init(.sRGB, red: Double(hex >> 16 & 255) / 255, green: Double(hex >> 8 & 255) / 255, blue: Double(hex & 255) / 255)
    }
}

/// Same colors as WidgetAppearance.java
struct Palette {
    let indigo: Bool
    var background: Color { Color(hex: indigo ? 0x16202A : 0xFAF6EF) }
    var primary: Color { Color(hex: indigo ? 0xF2F6FA : 0x1C2B36) }
    var secondary: Color { Color(hex: indigo ? 0xB4C6D6 : 0x5A6E82) }
    var done: Color { Color(hex: indigo ? 0x8FA4B8 : 0x8AA0B4) }
    var divider: Color { indigo ? .white.opacity(0.2) : Color(hex: 0x213A50).opacity(0.18) }
    var ring: Color { Color(hex: indigo ? 0x8FA9C0 : 0xA89D8B) }
    var check: Color { Color(hex: indigo ? 0x7EAAD0 : 0x213A50) }
    var tick: Color { indigo ? Color(hex: 0x172A3C) : .white }
    var addButton: Color { Color(hex: indigo ? 0x345A7D : 0x213A50) }
}

func link(_ action: String, _ note: String?, _ item: String? = nil) -> URL {
    var c = URLComponents()
    c.scheme = "texo"
    c.host = action
    c.queryItems = [URLQueryItem(name: "note", value: note), URLQueryItem(name: "item", value: item)].filter { $0.value != nil }
    return c.url!
}

/// Circle, tick and strikethrough all follow isOn, so macOS flips them together the moment the
/// toggle is clicked, before the widget reloads.
struct TaskToggleStyle: ToggleStyle {
    let colors: Palette
    let lines: Int

    func makeBody(configuration: Configuration) -> some View {
        TaskLabel(on: configuration.isOn, text: configuration.label, colors: colors, lines: lines)
    }
}

struct TaskLabel<Label: View>: View {
    /// Clear and tinted desktop styles keep only each shape's outline, so a tick drawn on a filled circle
    /// would vanish. Symbols with the tick or plus cut out stay readable.
    @Environment(\.widgetRenderingMode) private var renderingMode
    let on: Bool
    let text: Label
    let colors: Palette
    let lines: Int

    var body: some View {
        HStack(alignment: .top, spacing: Layout.gap) {
            ZStack {
                if on && renderingMode != .fullColor {
                    Image(systemName: "checkmark.circle.fill").resizable()
                } else if on {
                    Circle().fill(colors.check)
                    Image(systemName: "checkmark").font(.system(size: 8, weight: .bold)).foregroundStyle(colors.tick)
                } else {
                    Circle().strokeBorder(colors.ring, lineWidth: 1.4)
                }
            }
            .frame(width: Layout.circle, height: Layout.circle)
            text
                .font(.system(size: Layout.fontSize))
                .strikethrough(on)
                .foregroundStyle(on ? colors.done : colors.primary)
                .lineLimit(lines)
                .multilineTextAlignment(.leading)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.vertical, Layout.rowPadding)
        .contentShape(Rectangle())
    }
}

enum Layout {
    static let margin: CGFloat = 14
    static let circle: CGFloat = 16
    static let gap: CGFloat = 9
    static let fontSize: CGFloat = 13
    static let rowPadding: CGFloat = 5
    static let deleteWidth: CGFloat = 24
    static let footer: CGFloat = 20
}

struct TaskRows: View {
    let entry: Entry
    let list: Checklist
    let colors: Palette
    let size: CGSize
    let compact: Bool

    private var lines: Int { compact ? 2 : 3 }
    private var deleteWidth: CGFloat { compact ? 0 : Layout.deleteWidth }

    private func height(_ task: Task) -> CGFloat {
        let font = NSFont.systemFont(ofSize: Layout.fontSize)
        let line = ceil(font.ascender - font.descender + font.leading)
        let width = size.width - Layout.circle - Layout.gap - deleteWidth
        let box = (task.text as NSString).boundingRect(
            with: CGSize(width: max(width, 20), height: .greatestFiniteMagnitude),
            options: [.usesLineFragmentOrigin, .usesFontLeading], attributes: [.font: font])
        let count = min(max((box.height / line).rounded(), 1), CGFloat(lines))
        return count * line + Layout.rowPadding * 2
    }

    private func split(available: CGFloat) -> [[Task]] {
        var pages: [[Task]] = [], current: [Task] = [], used: CGFloat = 0
        for task in list.items {
            let h = height(task)
            if !current.isEmpty && used + h > available {
                pages.append(current)
                current = []
                used = 0
            }
            current.append(task)
            used += h
        }
        if !current.isEmpty { pages.append(current) }
        return pages
    }

    var body: some View {
        let whole = split(available: size.height)
        let pages = whole.count > 1 ? split(available: size.height - Layout.footer) : whole
        let page = min(max(entry.page, 0), pages.count - 1)
        VStack(alignment: .leading, spacing: 0) {
            ForEach(pages[page], id: \.id) { row($0) }
            Spacer(minLength: 0)
            if pages.count > 1 { footer(page, pages.count) }
        }
    }

    private func row(_ task: Task) -> some View {
        Toggle(isOn: task.checked, intent: ToggleTask(noteId: list.id, itemId: task.id, checked: !task.checked)) {
            Text(task.text)
        }
        .toggleStyle(TaskToggleStyle(colors: colors, lines: lines))
        .padding(.trailing, deleteWidth)
        .overlay {
            // Above the toggle: the text opens the edit sheet, the × deletes
            HStack(spacing: 0) {
                Color.clear.frame(width: Layout.circle + Layout.gap).allowsHitTesting(false)
                Link(destination: link("edit", list.id, task.id)) {
                    Color.clear.contentShape(Rectangle())
                }
                .accessibilityLabel("Edit \(task.text)")
                if !compact {
                    Button(intent: DeleteTask(noteId: list.id, itemId: task.id)) {
                        Image(systemName: "xmark")
                            .font(.system(size: 10, weight: .medium))
                            .foregroundStyle(colors.secondary)
                            .frame(width: deleteWidth)
                            .frame(maxHeight: .infinity)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Delete \(task.text)")
                }
            }
        }
    }

    private func footer(_ page: Int, _ count: Int) -> some View {
        HStack(spacing: 4) {
            Text("\(page + 1) of \(count)").font(.system(size: 11)).foregroundStyle(colors.secondary)
            Spacer()
            pager("chevron.up", "Previous tasks", page - 1, enabled: page > 0)
            pager("chevron.down", "More tasks", page + 1, enabled: page < count - 1)
        }
        .frame(height: Layout.footer)
    }

    @ViewBuilder
    private func pager(_ icon: String, _ label: String, _ page: Int, enabled: Bool) -> some View {
        let image = Image(systemName: icon)
            .font(.system(size: 11, weight: .semibold))
            .foregroundStyle(colors.secondary.opacity(enabled ? 1 : 0.35))
            .frame(width: 28, height: Layout.footer)
            .contentShape(Rectangle())
        if !enabled {
            image.accessibilityHidden(true)
        } else {
            Button(intent: ShowPage(key: entry.pageKey, page: page)) { image }
                .buttonStyle(.plain)
                .accessibilityLabel(label)
        }
    }
}

struct TodoView: View {
    @Environment(\.widgetFamily) private var family
    @Environment(\.widgetRenderingMode) private var renderingMode
    let entry: Entry

    private var message: String {
        if entry.isMissing { return "This checklist isn't available.\nRight-click and choose Edit Widget." }
        if entry.checklist == nil { return "No checklists yet.\nOpen texō to make one." }
        return "No tasks yet.\nClick + to add a task."
    }

    var body: some View {
        let colors = Palette(indigo: entry.state.isIndigo)
        VStack(spacing: 0) {
            HStack(spacing: 8) {
                Link(destination: link("open", entry.checklist?.id)) {
                    Text(entry.checklist?.title ?? "To-Do List")
                        .font(.system(size: 15, weight: .bold))
                        .foregroundStyle(colors.primary)
                        .lineLimit(1)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .contentShape(Rectangle())
                }
                if let list = entry.checklist {
                    Link(destination: link("add", list.id)) {
                        if renderingMode == .fullColor {
                            Image(systemName: "plus")
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundStyle(.white)
                                .frame(width: 26, height: 26)
                                .background(Circle().fill(colors.addButton))
                        } else {
                            Image(systemName: "plus.circle.fill").resizable().frame(width: 26, height: 26)
                        }
                    }
                    .accessibilityLabel("Add task")
                }
            }
            .frame(height: 26)
            Rectangle().fill(colors.divider).frame(height: 1).padding(.top, 8).padding(.bottom, 4)
            if let list = entry.checklist, !list.items.isEmpty {
                GeometryReader { geo in
                    TaskRows(entry: entry, list: list, colors: colors, size: geo.size, compact: family == .systemSmall)
                }
            } else {
                Text(message)
                    .font(.system(size: 12))
                    .foregroundStyle(colors.secondary)
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .padding(Layout.margin)
        .containerBackground(for: .widget) {
            colors.background.opacity(Double(entry.state.opacity ?? 100) / 100)
        }
    }
}

@main
struct TexoWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "TexoTodo", intent: ChooseChecklist.self, provider: Provider()) { entry in
            TodoView(entry: entry)
        }
        .configurationDisplayName("Checklist")
        .description("See and tick off your tasks.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .systemExtraLarge])
        .contentMarginsDisabled()
    }
}
