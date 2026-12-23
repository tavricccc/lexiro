import XCTest

final class Tests: XCTestCase {
  let app = XCUIApplication(bundleIdentifier: "app.lexiro.ios")
  let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
  override func setUp() { continueAfterFailure = true; app.launch(); _ = app.staticTexts["單字集"].waitForExistence(timeout: 20); sleep(1) }

  func shot(_ name: String) {
    try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "/tmp/smoke/\(name).png"))
  }
  func open(_ path: String) {
    XCUIDevice.shared.system.open(URL(string: "lexiroapp://\(path)")!)
    for label in ["Open", "打開"] where springboard.buttons[label].waitForExistence(timeout: 2) { springboard.buttons[label].tap(); break }
    sleep(2)
  }
  func any(_ label: String) -> XCUIElement { app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", label)).firstMatch }
  func blank(_ n: Int) -> XCUIElement { app.descendants(matching: .any).matching(NSPredicate(format: "label == %@ OR label BEGINSWITH %@", "第 \(n) 格", "第 \(n) 格：")).firstMatch }
  func start(_ query: String, _ button: String = "開始練習") {
    open("practice?set=gsat&\(query)"); let b = app.buttons[button].firstMatch
    XCTAssert(b.waitForExistence(timeout: 10), "no \(button)"); b.tap(); sleep(2)
  }

  func test1Pages() {
    shot("01-today")
    for (n, tab) in ["單字", "進度", "對戰", "我"].enumerated() { app.tabBars.buttons[tab].firstMatch.tap(); sleep(2); shot("02-tab\(n)") }
    for (n, p) in ["library/gsat", "me/preferences", "me/agents", "sets/gsat/settings"].enumerated() { open(p); shot("03-page\(n)") }
  }
  func test2Drag() {
    start("task=wordBank"); shot("10-bank")
    any("overlooked").press(forDuration: 0.05, thenDragTo: blank(3)); sleep(1)
    XCTAssertEqual(blank(3).label, "第 3 格：overlooked"); shot("11-dropped")
    any("part").press(forDuration: 0.05, thenDragTo: blank(2)); sleep(1)
    XCTAssertEqual(blank(2).label, "第 2 格：part")
    blank(3).press(forDuration: 0.6, thenDragTo: blank(2)); sleep(1)
    XCTAssertEqual(blank(2).label, "第 2 格：overlooked"); XCTAssertEqual(blank(3).label, "第 3 格：part"); shot("12-swapped")
    blank(3).press(forDuration: 0.6, thenDragTo: any("effortless")); sleep(1)
    XCTAssertEqual(blank(3).label, "第 3 格"); shot("13-returned")
    blank(1).tap(); any("lured").tap(); sleep(1)
    XCTAssertEqual(blank(1).label, "第 1 格：lured")
    app.buttons["看答案"].firstMatch.tap(); sleep(2); shot("14-revealed")
  }
  func test3Exam() {
    start("mode=exam", "開始考試"); any("ambiguous").tap(); sleep(1); shot("20-exam")
    app.buttons["答案卡"].firstMatch.tap(); sleep(1); shot("21-sheet")
    let last = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", "第 33 題")).firstMatch
    if last.exists { last.tap(); sleep(2) }
    let box = app.textViews.firstMatch
    if box.waitForExistence(timeout: 3) { box.tap(); sleep(1); box.typeText("Last month I stopped using my phone in bed."); shot("22-essay-keyboard") } else { XCTFail("no essay box"); shot("22-none") }
    app.buttons["交卷"].firstMatch.tap(); sleep(1); shot("23-alert")
    app.alerts.buttons["交卷"].tap(); sleep(2); shot("24-results"); app.swipeUp(); sleep(1); shot("25-results2")
  }
  func test4Kinds() {
    for t in ["listening", "spelling", "match", "discourse", "mixed", "translation", "custom", "meaning"] {
      app.terminate(); app.launch(); _ = app.staticTexts["單字集"].waitForExistence(timeout: 15); sleep(1)
      start("task=\(t)"); shot("30-\(t)")
      let see = app.buttons["看答案"].firstMatch; if see.exists { see.tap(); sleep(2); shot("31-\(t)") }
    }
  }
  func test5Cards() { open("sets/gsat/cards"); shot("40-cards"); app.swipeLeft(); sleep(1); shot("41-cards-next"); app.tap(); sleep(1); shot("42-cards-flip") }
}
