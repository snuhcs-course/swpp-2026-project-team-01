// kakao-ax: the Mac relay's accessibility helper (host-kakaotalk-mac-relay
// designs 5, 7, 8 and 9). Build on the Mac with
//   xcrun swiftc -O -o kakao-ax helper/KakaoAX.swift
// Commands, each printing one JSON object:
//   supervise <node> <args...>  run the daemon as a child and restart it after
//                               a crash; macOS attributes the child (and the
//                               kakaocli it runs) to this binary, which holds
//                               the Accessibility grant
//   probe                       {trusted, locked, kakaoRunning, kakaoVersion, roomCheck}
//   rows                        {names: [...]}: the chat list's name labels
//   leave --name <name>         {stage, detail}: leave the group whose chat-list
//                               label is exactly <name>
// The room check (group-chat-scheduling design 10), for a group the name rule
// cannot address; each answers {stage, detail} when it stops:
//   room-scan --label <label>   {stage: "scanned", windows: [{digest, messages:
//                               [{sender, text}]}]}: open each row labeled
//                               exactly <label>, one at a time, and read its window
//   room-post --label <label> --index <n> --digest <hex> --text <text>
//                               {stage: "typed"}: reopen the n-th such row and type
//                               only if its window's digest is still <hex>
//   room-leave --label <label> --index <n> --digest <hex>
//                               {stage: "pressed"}: the same, then leave by the menu
// The chat list's shape is kakaocli's (AXWindow "Main Window" > AXScrollArea >
// AXTable > AXRow > AXCell > AXStaticText _NS:18 or _NS:40). The chat window's
// menu and its leave item are looked up by title and fail closed: nothing is
// pressed unless exactly one candidate is found. A chat window's messages and
// input field are in no recorded fixture, so the room commands answer
// "unrecorded" before touching anything (roomCheckRecorded).

import AppKit
import ApplicationServices
import CoreGraphics
import CryptoKit
import Foundation

let bundleId = "com.kakao.KakaoTalkMac"
let nameLabelIds: Set<String> = ["_NS:18", "_NS:40"]
let menuTitles = ["메뉴", "Menu", "더보기", "More"]
let leaveTitles = ["나가기", "채팅방 나가기", "Leave", "Leave Chat", "Leave chatroom"]
// Whether an opened chat window's messages and input field are recorded
// (windowMessages and inputField below). The fixtures hold the chat list only
// (fixtures/ax/rows.json), so this stays false, probe says so, the relay asks
// for no room check, and every room command answers "unrecorded" before it
// touches anything, until a window is recorded on the Mac mini (README,
// "Before the room check runs").
let roomCheckRecorded = false

func emit(_ object: [String: Any], code: Int32 = 0) -> Never {
  let data = (try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys])) ?? Data("{}".utf8)
  FileHandle.standardOutput.write(data)
  FileHandle.standardOutput.write(Data("\n".utf8))
  exit(code)
}

func attr(_ element: AXUIElement, _ name: String) -> AnyObject? {
  var value: AnyObject?
  return AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success ? value : nil
}
func str(_ element: AXUIElement, _ name: String) -> String { (attr(element, name) as? String) ?? "" }
func role(_ element: AXUIElement) -> String { str(element, kAXRoleAttribute) }
func ident(_ element: AXUIElement) -> String { str(element, "AXIdentifier") }
func children(_ element: AXUIElement) -> [AXUIElement] { (attr(element, kAXChildrenAttribute) as? [AXUIElement]) ?? [] }
func press(_ element: AXUIElement) -> Bool { AXUIElementPerformAction(element, kAXPressAction as CFString) == .success }
func label(_ element: AXUIElement) -> String {
  [str(element, kAXTitleAttribute), str(element, kAXDescriptionAttribute), str(element, kAXValueAttribute)].first { !$0.isEmpty } ?? ""
}

func screenLocked() -> Bool {
  let session = CGSessionCopyCurrentDictionary() as? [String: Any] ?? [:]
  return (session["CGSSessionScreenIsLocked"] as? Bool) ?? ((session["CGSSessionScreenIsLocked"] as? Int) == 1)
}

func kakaoApp() -> NSRunningApplication? { NSRunningApplication.runningApplications(withBundleIdentifier: bundleId).first }

func kakaoVersion() -> String? {
  Bundle(url: URL(fileURLWithPath: "/Applications/KakaoTalk.app"))?.infoDictionary?["CFBundleShortVersionString"] as? String
}

func windows(_ app: AXUIElement) -> [AXUIElement] {
  ((attr(app, kAXWindowsAttribute) as? [AXUIElement]) ?? []).filter { role($0) == "AXWindow" }
}

// Finds elements depth first, skipping menus.
func findAll(_ element: AXUIElement, depth: Int = 0, maxDepth: Int = 14, _ match: (AXUIElement) -> Bool) -> [AXUIElement] {
  if depth > maxDepth { return [] }
  var found = match(element) ? [element] : []
  for child in children(element) where !role(child).hasPrefix("AXMenu") || depth == 0 {
    found += findAll(child, depth: depth + 1, maxDepth: maxDepth, match)
  }
  return found
}

// The main window, opened from the status menu when KakaoTalk keeps it hidden.
func mainWindow(_ app: AXUIElement, running: NSRunningApplication) -> AXUIElement? {
  if let window = windows(app).first(where: { ident($0) == "Main Window" }) { return window }
  for item in findAll(app, maxDepth: 6, { ident($0) == "showFirstWindow:" }) { _ = press(item) }
  running.activate()
  for _ in 0..<20 {
    Thread.sleep(forTimeInterval: 0.25)
    if let window = windows(app).first(where: { ident($0) == "Main Window" }) { return window }
  }
  return nil
}

func chatTable(_ window: AXUIElement) -> AXUIElement? {
  // The chats tab is an AXCheckBox in kakaocli's notes and an AXButton in KakaoTalk 26.
  if let tab = findAll(window, maxDepth: 6, { ident($0) == "chatrooms" && ["AXCheckBox", "AXButton"].contains(role($0)) }).first {
    _ = press(tab)
    Thread.sleep(forTimeInterval: 0.3)
  }
  for area in children(window) where role(area) == "AXScrollArea" {
    if let table = children(area).first(where: { role($0) == "AXTable" }) { return table }
  }
  return nil
}

func rowNames(_ table: AXUIElement) -> [(row: AXUIElement, name: String)] {
  var rows: [(AXUIElement, String)] = []
  for row in children(table) where role(row) == "AXRow" {
    for cell in children(row) where role(cell) == "AXCell" {
      if let text = children(cell).first(where: { role($0) == "AXStaticText" && nameLabelIds.contains(ident($0)) }) {
        rows.append((row, str(text, kAXValueAttribute)))
        break
      }
    }
  }
  return rows
}

func chatList() -> (app: AXUIElement, table: AXUIElement, rows: [(row: AXUIElement, name: String)])? {
  guard !screenLocked(), let running = kakaoApp() else { return nil }
  let app = AXUIElementCreateApplication(running.processIdentifier)
  guard let window = mainWindow(app, running: running), let table = chatTable(window) else { return nil }
  return (app, table, rowNames(table))
}

func probe() -> Never {
  emit(["kakaoRunning": kakaoApp() != nil, "kakaoVersion": kakaoVersion() ?? "", "locked": screenLocked(), "roomCheck": roomCheckRecorded, "trusted": AXIsProcessTrusted()])
}

func rows() -> Never {
  guard let list = chatList() else { emit(["available": false, "names": NSNull()], code: 2) }
  emit(["available": true, "names": list.rows.map(\.name)])
}

func pressReturn() {
  for down in [true, false] { CGEvent(keyboardEventSource: nil, virtualKey: 36, keyDown: down)?.post(tap: .cghidEventTap) }
}

func waitFor<T>(seconds: Double, _ body: () -> T?) -> T? {
  let deadline = Date().addingTimeInterval(seconds)
  while Date() < deadline {
    if let value = body() { return value }
    Thread.sleep(forTimeInterval: 0.25)
  }
  return nil
}

func closeWindow(_ window: AXUIElement) {
  if let close = attr(window, kAXCloseButtonAttribute) { _ = press(close as! AXUIElement) }
}

// Opens one chat-list row in a window of its own: every other chat window
// closes first, so the one that opens is the row's; the row is selected and
// the selection read back before Return opens it; exactly one chat window must
// open. Any failure emits `failStage` and exits, with nothing pressed in a chat.
func openRow(_ list: (app: AXUIElement, table: AXUIElement, rows: [(row: AXUIElement, name: String)]), _ row: AXUIElement, failStage: String) -> AXUIElement {
  for window in windows(list.app) where ident(window) != "Main Window" { closeWindow(window) }
  guard waitFor(seconds: 3, { windows(list.app).allSatisfy { ident($0) == "Main Window" } ? true : nil }) != nil else {
    emit(["detail": "another window stayed open", "stage": failStage])
  }
  guard AXUIElementSetAttributeValue(list.table, kAXSelectedRowsAttribute as CFString, [row] as CFTypeRef) == .success,
        let selected = attr(list.table, kAXSelectedRowsAttribute) as? [AXUIElement], selected.count == 1, selected[0] == row else {
    emit(["detail": "row not selected", "stage": failStage])
  }
  Thread.sleep(forTimeInterval: 0.2)
  pressReturn()
  let opened: [AXUIElement]? = waitFor(seconds: 5) {
    let chats = windows(list.app).filter { ident($0) != "Main Window" }
    return chats.isEmpty ? nil : chats
  }
  guard let opened, opened.count == 1 else { emit(["detail": "no single chat window opened", "stage": failStage]) }
  return opened[0]
}

// Leaves the room of an opened chat window through its menu, then confirms in the alert.
func leaveThroughMenu(_ app: AXUIElement, _ chat: AXUIElement) -> Never {
  let menus = findAll(chat) { ["AXButton", "AXMenuButton", "AXPopUpButton"].contains(role($0)) && menuTitles.contains(label($0)) }
  guard menus.count == 1 else { emit(["detail": "\(menus.count) menu buttons", "stage": "no_menu"]) }
  _ = press(menus[0])
  let leaveItem: AXUIElement? = waitFor(seconds: 3) {
    let items = findAll(app, maxDepth: 18) { ["AXMenuItem", "AXButton"].contains(role($0)) && leaveTitles.contains(label($0)) }
    return items.count == 1 ? items[0] : nil
  }
  guard let leaveItem else { emit(["detail": "no single leave item", "stage": "no_item"]) }
  _ = press(leaveItem)

  // The confirmation alert: a sheet or dialog with a leave button.
  let confirm: AXUIElement? = waitFor(seconds: 5) {
    let buttons = findAll(app, maxDepth: 18) { role($0) == "AXButton" && leaveTitles.contains(label($0)) && $0 != leaveItem }
    return buttons.count == 1 ? buttons[0] : nil
  }
  guard let confirm else { emit(["detail": "no confirmation", "stage": "no_confirm"]) }
  _ = press(confirm)
  emit(["detail": "pressed", "stage": "pressed"])
}

func leave(name: String) -> Never {
  guard let list = chatList() else { emit(["detail": "chat list unavailable", "stage": "no_menu"]) }
  let matches = list.rows.filter { $0.name.localizedCaseInsensitiveContains(name) }
  guard matches.count == 1, matches[0].name == name else { emit(["detail": "\(matches.count) rows match", "stage": "not_found"]) }
  let chat = openRow(list, matches[0].row, failStage: "no_menu")
  // The opened window must show the room's name as its title; anything else fails closed.
  guard str(chat, kAXTitleAttribute) == name else {
    closeWindow(chat)
    emit(["detail": "opened window does not show the name", "stage": "not_found"])
  }
  leaveThroughMenu(list.app, chat)
}

// ---------------------------------------------------------------------------
// The room check (group-chat-scheduling design 10). The relay decides which
// window shows the room it means (src/room-check.ts); the helper only opens
// rows, reports what each window shows, and acts in one window only when it
// still shows exactly what the scan reported (its digest).

// An opened chat window's messages, oldest first: the sender label shown for
// each (nil for the account's own) and its text, text messages only. Not
// recorded: no fixture shows which elements of a chat window hold a message,
// its sender and its text, whether a run of one sender's messages repeats the
// name, or whether the list holds only the visible rows. So this reads
// nothing, and roomCheckRecorded stays false until a window is recorded.
func windowMessages(_ chat: AXUIElement) -> [(sender: String?, text: String)]? {
  nil
}

// An opened chat window's message input field. Not recorded either: kakaocli
// finds one, but no fixture here shows which element it is.
func inputField(_ chat: AXUIElement) -> AXUIElement? {
  nil
}

func messagesJson(_ messages: [(sender: String?, text: String)]) -> [[String: Any]] {
  messages.map { ["sender": $0.sender ?? NSNull(), "text": $0.text] }
}

// SHA-256 of the messages as the scan reports them, in hex.
func digestOf(_ messages: [(sender: String?, text: String)]) -> String {
  let data = (try? JSONSerialization.data(withJSONObject: messagesJson(messages), options: [.sortedKeys])) ?? Data()
  return SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
}

func labeledRows(_ list: (app: AXUIElement, table: AXUIElement, rows: [(row: AXUIElement, name: String)]), _ label: String) -> [(row: AXUIElement, name: String)] {
  list.rows.filter { $0.name == label }
}

// Opens the index-th row labeled `label` and returns its window, which must
// show the label as its title; anything else emits `failStage`.
func openLabeled(_ label: String, _ index: Int, failStage: String) -> (app: AXUIElement, chat: AXUIElement) {
  guard let list = chatList() else { emit(["detail": "chat list unavailable", "stage": "unavailable"]) }
  let rows = labeledRows(list, label)
  guard index < rows.count else { emit(["detail": "\(rows.count) rows labeled", "stage": "not_found"]) }
  let chat = openRow(list, rows[index].row, failStage: failStage)
  guard str(chat, kAXTitleAttribute) == label else {
    closeWindow(chat)
    emit(["detail": "opened window does not show the label", "stage": failStage])
  }
  return (list.app, chat)
}

func roomScan(label: String) -> Never {
  guard roomCheckRecorded else { emit(["detail": "chat window not recorded", "stage": "unrecorded"]) }
  guard let list = chatList() else { emit(["detail": "chat list unavailable", "stage": "unavailable"]) }
  let count = labeledRows(list, label).count
  guard count > 0 else { emit(["detail": "0 rows labeled", "stage": "not_found"]) }
  var scanned: [[String: Any]] = []
  for index in 0..<count {
    // The list is read again for each row, and must still hold as many.
    guard let current = chatList(), labeledRows(current, label).count == count else { emit(["detail": "rows changed", "stage": "unavailable"]) }
    let (_, chat) = openLabeled(label, index, failStage: "no_window")
    guard let messages = windowMessages(chat) else {
      closeWindow(chat)
      emit(["detail": "window unreadable", "stage": "unavailable"])
    }
    scanned.append(["digest": digestOf(messages), "messages": messagesJson(messages)])
    closeWindow(chat)
  }
  emit(["stage": "scanned", "windows": scanned])
}

func roomPost(label: String, index: Int, digest: String, text: String) -> Never {
  guard roomCheckRecorded else { emit(["detail": "chat window not recorded", "stage": "unrecorded"]) }
  let (_, chat) = openLabeled(label, index, failStage: "no_window")
  guard let messages = windowMessages(chat), digestOf(messages) == digest else {
    closeWindow(chat)
    emit(["detail": "window changed", "stage": "changed"])
  }
  guard let input = inputField(chat),
        AXUIElementSetAttributeValue(input, kAXFocusedAttribute as CFString, kCFBooleanTrue) == .success,
        AXUIElementSetAttributeValue(input, kAXValueAttribute as CFString, text as CFTypeRef) == .success,
        str(input, kAXValueAttribute) == text else {
    if let input = inputField(chat) { _ = AXUIElementSetAttributeValue(input, kAXValueAttribute as CFString, "" as CFTypeRef) }
    emit(["detail": "input field not set", "stage": "no_input"])
  }
  // From here the text may go out: a field that does not empty is reported as
  // such, and the relay's landing check decides.
  pressReturn()
  guard waitFor(seconds: 3, { str(input, kAXValueAttribute).isEmpty ? true : nil }) != nil else {
    emit(["detail": "input field did not empty", "stage": "unsure"], code: 1)
  }
  emit(["detail": "typed", "stage": "typed"])
}

func roomLeave(label: String, index: Int, digest: String) -> Never {
  guard roomCheckRecorded else { emit(["detail": "chat window not recorded", "stage": "unrecorded"]) }
  let (app, chat) = openLabeled(label, index, failStage: "no_menu")
  guard let messages = windowMessages(chat), digestOf(messages) == digest else {
    closeWindow(chat)
    emit(["detail": "window changed", "stage": "changed"])
  }
  leaveThroughMenu(app, chat)
}

// Runs the daemon as a child and restarts it, waiting 1 s, then doubling up to 60 s,
// after each exit; a run that lasted ten minutes resets the wait.
func supervise(_ command: [String]) -> Never {
  guard let executable = command.first else { emit(["error": "supervise needs a command"], code: 64) }
  var child: Process?
  for sig in [SIGTERM, SIGINT] {
    signal(sig, SIG_IGN)
    let source = DispatchSource.makeSignalSource(signal: sig, queue: .main)
    source.setEventHandler {
      child?.terminate()
      exit(0)
    }
    source.resume()
    _ = Unmanaged.passRetained(source)
  }
  DispatchQueue.global().async {
    var wait = 1.0
    while true {
      let process = Process()
      process.executableURL = URL(fileURLWithPath: executable)
      process.arguments = Array(command.dropFirst())
      child = process
      let started = Date()
      do {
        try process.run()
        process.waitUntilExit()
      } catch {
        FileHandle.standardError.write(Data("kakao-ax: could not start \(executable)\n".utf8))
      }
      wait = Date().timeIntervalSince(started) > 600 ? 1 : min(wait * 2, 60)
      Thread.sleep(forTimeInterval: wait)
    }
  }
  dispatchMain()
}

let args = Array(CommandLine.arguments.dropFirst())
switch args.first {
case "probe": probe()
case "rows": rows()
case "leave":
  guard args.count == 3, args[1] == "--name", !args[2].isEmpty else { emit(["error": "usage: leave --name <name>"], code: 64) }
  leave(name: args[2])
case "room-scan":
  guard args.count == 3, args[1] == "--label", !args[2].isEmpty else { emit(["error": "usage: room-scan --label <label>"], code: 64) }
  roomScan(label: args[2])
case "room-post":
  guard args.count == 9, args[1] == "--label", !args[2].isEmpty, args[3] == "--index", let index = Int(args[4]), index >= 0,
        args[5] == "--digest", args[6].count == 64, args[7] == "--text", !args[8].isEmpty else {
    emit(["error": "usage: room-post --label <label> --index <n> --digest <hex> --text <text>"], code: 64)
  }
  roomPost(label: args[2], index: index, digest: args[6], text: args[8])
case "room-leave":
  guard args.count == 7, args[1] == "--label", !args[2].isEmpty, args[3] == "--index", let index = Int(args[4]), index >= 0,
        args[5] == "--digest", args[6].count == 64 else {
    emit(["error": "usage: room-leave --label <label> --index <n> --digest <hex>"], code: 64)
  }
  roomLeave(label: args[2], index: index, digest: args[6])
case "supervise": supervise(Array(args.dropFirst()))
default: emit(["error": "usage: kakao-ax probe | rows | leave --name <name> | room-scan | room-post | room-leave | supervise <command...>"], code: 64)
}
