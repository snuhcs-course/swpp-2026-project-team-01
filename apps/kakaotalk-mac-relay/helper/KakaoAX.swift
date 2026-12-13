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
// AXTable > AXRow > AXCell > AXStaticText _NS:18 or _NS:40). A chat window's
// shape was recorded on the Mac mini on 2026-11-30 with KakaoTalk 26.10.0 in
// English (fixtures/ax/chat-window.json and chat-list-row.json), and
// src/chat-window.ts states the reading rules where that recording tests them:
// the two must change together. Everything is looked up by role and by an
// identifier or a recorded title, and fails closed: nothing is pressed unless
// exactly one candidate is found. The helper posts no keyboard or mouse event:
// it opens a room through its chat-list row's menu, sends with the window's
// Send button and leaves through the window's menu, all by accessibility
// actions, so nothing it does can land in another application.

import AppKit
import ApplicationServices
import CoreGraphics
import CryptoKit
import Foundation

let bundleId = "com.kakao.KakaoTalkMac"
let nameLabelIds: Set<String> = ["_NS:18", "_NS:40"]
// The titles the recording shows, in English: the chat window's menu button,
// the menu's leave item, the button that confirms leaving, and the Send
// button. KakaoTalk in another language shows other titles, and then nothing
// is pressed.
let menuTitles = ["Menu"]
let leaveTitles = ["Leave chatroom"]
let confirmTitles = ["Leave"]
let sendTitles = ["Send"]
// The item of a chat-list row's menu that opens the room, by its identifier.
let openItemId = "openChatRoom:"
// A member's message text starts this far from its cell's left edge, and the
// account's own ends this far from the right edge (src/chat-window.ts).
let memberLeft = 60.0
let ownRight = 18.0
let edgeSlack = 2.0
// Whether an opened chat window's messages and input field are recorded
// (windowMessages and inputField below). While this is false, probe says so,
// the relay asks for no room check, and every room command answers
// "unrecorded" before it touches anything.
let roomCheckRecorded = true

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

func frame(_ element: AXUIElement) -> CGRect? {
  guard let position = attr(element, kAXPositionAttribute), let size = attr(element, kAXSizeAttribute) else { return nil }
  var point = CGPoint.zero
  var extent = CGSize.zero
  guard CFGetTypeID(position) == AXValueGetTypeID(), CFGetTypeID(size) == AXValueGetTypeID(),
        AXValueGetValue(position as! AXValue, .cgPoint, &point), AXValueGetValue(size as! AXValue, .cgSize, &extent) else { return nil }
  return CGRect(origin: point, size: extent)
}

// The items of a menu shown under an element (a button or a chat-list cell)
// that match; a submenu's items are not the menu's own.
func menuItems(_ owner: AXUIElement, _ match: (AXUIElement) -> Bool) -> [AXUIElement] {
  children(owner).filter { role($0) == "AXMenu" }.flatMap { children($0).filter { role($0) == "AXMenuItem" && match($0) } }
}

func cancelMenus(_ owner: AXUIElement) {
  for menu in children(owner) where role(menu) == "AXMenu" { _ = AXUIElementPerformAction(menu, kAXCancelAction as CFString) }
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
// closes first, so the one that opens is the row's; the row's own menu is
// shown and its one "open" item pressed (Return and a double-click both need
// keyboard or mouse events, and Return opened nothing on 2026-11-30); exactly
// one chat window must open. Any failure emits `failStage` and exits, with
// nothing pressed in a chat.
func openRow(_ list: (app: AXUIElement, table: AXUIElement, rows: [(row: AXUIElement, name: String)]), _ row: AXUIElement, failStage: String) -> AXUIElement {
  for window in windows(list.app) where ident(window) != "Main Window" { closeWindow(window) }
  guard waitFor(seconds: 3, { windows(list.app).allSatisfy { ident($0) == "Main Window" } ? true : nil }) != nil else {
    emit(["detail": "another window stayed open", "stage": failStage])
  }
  guard let cell = children(row).first(where: { role($0) == "AXCell" }) else { emit(["detail": "row has no cell", "stage": failStage]) }
  // The menu takes a moment to take a press after it shows, so one more try.
  for _ in 0..<2 {
    _ = AXUIElementPerformAction(cell, kAXShowMenuAction as CFString)
    Thread.sleep(forTimeInterval: 0.5)
    let item: AXUIElement? = waitFor(seconds: 3) {
      let items = menuItems(cell) { ident($0) == openItemId }
      return items.count == 1 ? items[0] : nil
    }
    guard let item else {
      cancelMenus(cell)
      continue
    }
    _ = press(item)
    let opened: [AXUIElement]? = waitFor(seconds: 4) {
      let chats = windows(list.app).filter { ident($0) != "Main Window" }
      return chats.isEmpty ? nil : chats
    }
    if let opened {
      guard opened.count == 1 else { emit(["detail": "no single chat window opened", "stage": failStage]) }
      return opened[0]
    }
    cancelMenus(cell)
  }
  emit(["detail": "no single chat window opened", "stage": failStage])
}

// Leaves the room of an opened chat window through its menu, then confirms
// in the sheet. The menu button is the window's own child, the leave item the
// shown menu's own item, and the confirming button the window's sheet's own.
func leaveThroughMenu(_ chat: AXUIElement) -> Never {
  let menus = children(chat).filter { role($0) == "AXButton" && menuTitles.contains(label($0)) }
  guard menus.count == 1 else { emit(["detail": "\(menus.count) menu buttons", "stage": "no_menu"]) }
  // A window just opened answers a press and shows no menu (2026-11-30), so
  // the press is made again until the menu's leave item is there. A press
  // that shows the menu answers only when the menu closes, so it runs out its
  // time first.
  var leaveItem: AXUIElement?
  for _ in 0..<4 where leaveItem == nil {
    Thread.sleep(forTimeInterval: 0.5)
    _ = press(menus[0])
    leaveItem = waitFor(seconds: 1.5) {
      let items = menuItems(menus[0]) { leaveTitles.contains(str($0, kAXTitleAttribute)) && (attr($0, kAXEnabledAttribute) as? Bool) == true }
      return items.count == 1 ? items[0] : nil
    }
  }
  guard let leaveItem else {
    cancelMenus(menus[0])
    emit(["detail": "no single leave item", "stage": "no_item"])
  }
  _ = press(leaveItem)

  let confirm: AXUIElement? = waitFor(seconds: 5) {
    let buttons = confirmButtons(chat)
    return buttons.count == 1 ? buttons[0] : nil
  }
  guard let confirm else { emit(["detail": "no confirmation", "stage": "no_confirm"]) }
  _ = press(confirm)
  emit(["detail": "pressed", "stage": "pressed"])
}

// The buttons that confirm leaving: the "Leave" button of the sheet the chat
// window shows ("Do you want to leave the chatroom?", with "Leave Quietly"
// left as it is, and "Cancel").
func confirmButtons(_ chat: AXUIElement) -> [AXUIElement] {
  children(chat).filter { role($0) == "AXSheet" }.flatMap { children($0).filter { role($0) == "AXButton" && confirmTitles.contains(str($0, kAXTitleAttribute)) } }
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
  leaveThroughMenu(chat)
}

// ---------------------------------------------------------------------------
// The room check (group-chat-scheduling design 10). The relay decides which
// window shows the room it means (src/room-check.ts); the helper only opens
// rows, reports what each window shows, and acts in one window only when it
// still shows exactly what the scan reported (its digest).

// The window's message table: the one top-level scroll area's table.
func messageArea(_ chat: AXUIElement) -> (area: AXUIElement, table: AXUIElement)? {
  let found = children(chat).filter { role($0) == "AXScrollArea" }.flatMap { area in
    children(area).filter { role($0) == "AXTable" }.map { (area: area, table: $0) }
  }
  return found.count == 1 ? found[0] : nil
}

// An opened chat window's text messages, oldest first: the sender shown for
// each (nil for the account's own) and its text. The rules are those of
// src/chat-window.ts, which the recorded window tests. The table holds every
// loaded row, on screen or not. A row's cell holds a date (one button), a feed
// line (a text area with an identifier), a member's message that starts a run
// (profile button, name, text area, time), a member's next message in the run
// (the text area alone, 60 points from the cell's left edge) or the account's
// own (the text area alone, 18 points from the right edge). A member's message
// with no name above it, and a text at neither edge, get the sender "", which
// matches no one.
// Why the last windowMessages call read nothing, for the failure's detail: no
// message table, a row whose role did not read, or a row with no frame, with
// the row's place among the table's children. It names no text or sender.
var unreadableReason = ""

func windowMessages(_ chat: AXUIElement) -> [(sender: String?, text: String)]? {
  guard let (_, table) = messageArea(chat) else {
    unreadableReason = "no message table"
    return nil
  }
  var messages: [(sender: String?, text: String)] = []
  var run: String? = nil
  let rows = children(table)
  for (index, row) in rows.enumerated() {
    // A child whose role cannot be read (a call that timed out) is not skipped:
    // the window is unreadable.
    let rowRole = role(row)
    if rowRole.isEmpty {
      unreadableReason = "row \(index + 1) of \(rows.count) has no role"
      return nil
    }
    if rowRole != "AXRow" { continue }
    let cell = children(row).first { role($0) == "AXCell" }
    let parts = cell.map(children) ?? []
    let named = parts.count >= 2 && role(parts[0]) == "AXButton" && role(parts[1]) == "AXStaticText"
    if named { run = str(parts[1], kAXValueAttribute) }
    let texts = parts.filter { role($0) == "AXTextArea" }
    guard let cell, texts.count == 1, ident(texts[0]).isEmpty else {
      if !named { run = nil }
      continue
    }
    // A cell or a text with no place on screen cannot be told apart: unreadable.
    guard let cellFrame = frame(cell), let textFrame = frame(texts[0]) else {
      unreadableReason = "row \(index + 1) of \(rows.count) has no frame"
      return nil
    }
    let member = abs(Double(textFrame.minX - cellFrame.minX) - memberLeft) <= edgeSlack
    let own = abs(Double(cellFrame.maxX - textFrame.maxX) - ownRight) <= edgeSlack
    let text = str(texts[0], kAXValueAttribute)
    if own && !member {
      messages.append((nil, text))
      run = nil
    } else if member && !own {
      messages.append((run ?? "", text))
    } else {
      messages.append(("", text))
      run = nil
    }
  }
  return messages
}

// The window's messages once it has settled: read until two reads in a row
// give the same messages, for at most `seconds`. A window read at once after
// it opens may not have laid out its rows yet (2026-12-13: a room's first
// three reads ended "window unreadable" and a read minutes later worked), and
// a window still loading could give a digest the next read does not match.
// nil when no two reads in a row agreed in time; unreadableReason says why
// the last read failed, or that the reads kept changing.
func settledMessages(_ chat: AXUIElement, seconds: Double = 6) -> [(sender: String?, text: String)]? {
  let deadline = Date().addingTimeInterval(seconds)
  var last: String? = nil
  while true {
    if let messages = windowMessages(chat) {
      let digest = digestOf(messages)
      if digest == last { return messages }
      last = digest
      unreadableReason = "reads kept changing"
    } else {
      last = nil
    }
    if Date() >= deadline { return nil }
    Thread.sleep(forTimeInterval: 0.4)
  }
}

// Scrolls the message table to its end when it stands elsewhere, so the
// window ends with its newest message when KakaoTalk opened it at an older one.
func scrollToEnd(_ chat: AXUIElement) {
  guard let (area, _) = messageArea(chat) else { return }
  for bar in children(area) where role(bar) == "AXScrollBar" && str(bar, kAXOrientationAttribute) == (kAXVerticalOrientationValue as String) {
    if let value = attr(bar, kAXValueAttribute) as? NSNumber, value.doubleValue < 1 {
      _ = AXUIElementSetAttributeValue(bar, kAXValueAttribute as CFString, NSNumber(value: 1.0))
      Thread.sleep(forTimeInterval: 0.5)
    }
  }
}

// An opened chat window's message input field: the one text area in a
// top-level scroll area that holds no table (as kakaocli finds it).
func inputField(_ chat: AXUIElement) -> AXUIElement? {
  let fields = children(chat)
    .filter { area in role(area) == "AXScrollArea" && !children(area).contains { role($0) == "AXTable" } }
    .flatMap { children($0).filter { role($0) == "AXTextArea" } }
  return fields.count == 1 ? fields[0] : nil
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
  scrollToEnd(chat)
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
    guard let messages = settledMessages(chat) else {
      closeWindow(chat)
      emit(["detail": "window unreadable: \(unreadableReason)", "stage": "unavailable"])
    }
    scanned.append(["digest": digestOf(messages), "messages": messagesJson(messages)])
    closeWindow(chat)
  }
  emit(["stage": "scanned", "windows": scanned])
}

func roomPost(label: String, index: Int, digest: String, text: String) -> Never {
  guard roomCheckRecorded else { emit(["detail": "chat window not recorded", "stage": "unrecorded"]) }
  let (_, chat) = openLabeled(label, index, failStage: "no_window")
  guard let messages = settledMessages(chat) else {
    closeWindow(chat)
    emit(["detail": "window unreadable: \(unreadableReason)", "stage": "changed"])
  }
  guard digestOf(messages) == digest else {
    closeWindow(chat)
    emit(["detail": "window changed", "stage": "changed"])
  }
  // The Send button is found before anything is typed.
  let sends = children(chat).filter { role($0) == "AXButton" && sendTitles.contains(str($0, kAXTitleAttribute)) }
  guard let input = inputField(chat), sends.count == 1,
        AXUIElementSetAttributeValue(input, kAXFocusedAttribute as CFString, kCFBooleanTrue) == .success,
        AXUIElementSetAttributeValue(input, kAXValueAttribute as CFString, text as CFTypeRef) == .success,
        str(input, kAXValueAttribute) == text else {
    if let input = inputField(chat) { _ = AXUIElementSetAttributeValue(input, kAXValueAttribute as CFString, "" as CFTypeRef) }
    closeWindow(chat)
    emit(["detail": "input field not set", "stage": "no_input"])
  }
  // From here the text may go out: a field that does not empty is reported as
  // such, and the relay's landing check decides.
  // KakaoTalk takes a moment to see a value set this way: a press made at
  // once sent nothing on 2026-11-30, and one made later sent the text. Send
  // does nothing on an empty field, and no press is made again once the
  // window's newest message is the account's own with this text.
  for _ in 0..<3 {
    Thread.sleep(forTimeInterval: 0.5)
    if let now = windowMessages(chat), now.count > messages.count, let last = now.last, last.sender == nil, last.text == text { break }
    _ = press(sends[0])
    if waitFor(seconds: 2, { str(input, kAXValueAttribute).isEmpty ? true : nil }) != nil {
      // A window left open would mark the room's later messages read.
      closeWindow(chat)
      emit(["detail": "typed", "stage": "typed"])
    }
  }
  // The text is taken back so that it cannot go out later, and the window closed.
  _ = AXUIElementSetAttributeValue(input, kAXValueAttribute as CFString, "" as CFTypeRef)
  closeWindow(chat)
  emit(["detail": "input field did not empty", "stage": "unsure"], code: 1)
}

func roomLeave(label: String, index: Int, digest: String) -> Never {
  guard roomCheckRecorded else { emit(["detail": "chat window not recorded", "stage": "unrecorded"]) }
  let (_, chat) = openLabeled(label, index, failStage: "no_menu")
  guard let messages = settledMessages(chat) else {
    closeWindow(chat)
    emit(["detail": "window unreadable: \(unreadableReason)", "stage": "changed"])
  }
  guard digestOf(messages) == digest else {
    closeWindow(chat)
    emit(["detail": "window changed", "stage": "changed"])
  }
  leaveThroughMenu(chat)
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

// An accessibility call that gets no answer gives up after three seconds: a
// press that opens a menu answers only when the menu closes.
AXUIElementSetMessagingTimeout(AXUIElementCreateSystemWide(), 3)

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
