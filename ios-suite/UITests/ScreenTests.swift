import XCTest

/// The app itself on a simulator, signed in to the test copy of the website on this computer (ios-suite/e2e/server.mjs):
/// made-up people, nothing reaches the live site. Run by ci.sh.
final class ScreenTests: XCTestCase {
    private var app: XCUIApplication!
    private let password = "correct horse battery"
    private var web: XCUIElementQuery { app.webViews }

    override func setUp() {
        continueAfterFailure = false
        control("online")
        app = XCUIApplication()
    }

    override func tearDown() {
        if let run = testRun, run.failureCount + run.unexpectedExceptionCount > 0 {
            shot("FAILED-" + name.components(separatedBy: " ").last!.dropLast())
            diag("tree " + name, String(app.debugDescription.prefix(12000)))
        }
        XCUIDevice.shared.orientation = .portrait
        app.terminate()
        control("online")
    }

    // MARK: - tools

    @discardableResult
    private func control(_ what: String, _ more: String = "") -> [String: Any] {
        let done = DispatchSemaphore(value: 0)
        var out: [String: Any] = [:]
        URLSession(configuration: .ephemeral).dataTask(with: URL(string: "https://localhost/e2e/control?do=\(what)\(more)")!) { d, _, e in
            if let d = d, let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any] { out = j }
            if let e = e { print("E2E-CONTROL \(e.localizedDescription)") }
            done.signal()
        }.resume()
        _ = done.wait(timeout: .now() + 15)
        return out
    }

    private func shot(_ name: String) {
        guard let dir = ProcessInfo.processInfo.environment["TRIVEDI_SHOTS"] else { return }
        let kind = UIDevice.current.userInterfaceIdiom == .pad ? "pad" : "phone"
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "\(dir)/e2e-\(kind)-\(name).png"))
    }

    private func launch(reset: Bool = true, open: String? = nil, arguments: [String] = []) {
        app.launchEnvironment = ["TRIVEDI_TEST_BASE": "https://localhost", "TRIVEDI_TEST_RESET": reset ? "1" : "0"]
        if let o = open { app.launchEnvironment["TRIVEDI_TEST_OPEN"] = o }
        app.launchArguments = arguments
        app.launch()
    }

    private func must(_ e: XCUIElement, _ what: String, _ seconds: TimeInterval = 30, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(e.waitForExistence(timeout: seconds), "not on the screen: \(what)", file: file, line: line)
    }

    private func words(_ s: String) -> XCUIElement { web.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[c] %@", s)).firstMatch }
    private func webButton(_ s: String) -> XCUIElement { web.buttons[s].firstMatch }
    private var home: XCUIElement { app.buttons["card-ai"] }
    /// A card that is not turned on is not a button to VoiceOver, so it is looked for by name alone.
    private func card(_ t: String) -> XCUIElement { app.descendants(matching: .any).matching(identifier: "card-\(t)").firstMatch }

    /// The keyboard hides the Apps row, as it should; put it away the way a person does.
    private func hideKeyboard() {
        let keys = app.keyboards.firstMatch
        guard keys.exists else { return }
        for name in ["Done", "Hide keyboard", "selected"] {
            let b = app.buttons[name].firstMatch
            if b.exists && b.isHittable { b.tap(); break }
        }
        if keys.exists { web.firstMatch.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.06)).tap() }
        sleep(1)
    }

    private func fill(_ field: XCUIElement, _ text: String) {
        field.tap()
        _ = app.keyboards.firstMatch.waitForExistence(timeout: 8)
        sleep(1)                                          // the page moves as the keyboard comes up
        field.tap()
        sleep(1)
        field.typeText(text)
    }

    private func typeSignIn(_ user: String) {
        let name = web.textFields.firstMatch
        must(name, "sign-in page", 60)
        sleep(3)
        fill(name, user)
        if (name.value as? String) != user {              // a page still settling can lose the first letters
            name.press(forDuration: 1.2)
            let all = app.menuItems["Select All"]
            if all.waitForExistence(timeout: 3) { all.tap() }
            name.typeText(user)
        }
        fill(web.secureTextFields.firstMatch, password + "\n")
        let notNow = app.buttons["Not Now"]
        if notNow.waitForExistence(timeout: 3) { notNow.tap() }
    }

    private func signIn(_ user: String = "sam@example.com", open: String? = nil, arguments: [String] = []) {
        launch(open: open, arguments: arguments)
        typeSignIn(user)
        if open == nil { must(home, "Home after sign-in", 60) }
    }

    private var onPhone: Bool { app.buttons["apps-row"].exists }

    /// From inside a tool to another (or Home), the way a person does it.
    private func go(_ name: String) {
        hideKeyboard()
        let row = app.buttons["apps-row"]
        if row.exists {
            row.tap()
            let item = app.buttons.matching(NSPredicate(format: "label == %@ OR label == %@", name, "\(name) (open now)")).firstMatch
            must(item, "\(name) in the Apps menu", 8)
            item.tap()
        } else if app.tabBars.buttons[name].exists {
            app.tabBars.buttons[name].tap()
        } else {
            app.buttons[name].firstMatch.tap()      // the iPad's rail
        }
    }

    private func openCard(_ t: String) {
        let c = app.buttons["card-\(t)"]
        must(c, "card \(t)")
        for _ in 0..<4 where !c.isHittable { app.swipeUp() }
        c.tap()
    }

    private func account() {
        if !home.exists { go("Home") }
        let b = app.buttons["Account, settings and sign out"]
        must(b, "account button")
        b.tap()
    }

    private func swipeBack() {
        let v = web.firstMatch
        v.coordinate(withNormalizedOffset: CGVector(dx: 0.001, dy: 0.5))
            .press(forDuration: 0.05, thenDragTo: v.coordinate(withNormalizedOffset: CGVector(dx: 0.8, dy: 0.5)))
        sleep(2)
    }

    /// Ledger Desk asks for the password again when its web view is new (the books' key lives only in the open page).
    private func unlockBooksIfAsked() {
        if words("Unlock your books").waitForExistence(timeout: 6) { fill(web.secureTextFields.firstMatch, password + "\n") }
    }

    private func ledgerShows() { unlockBooksIfAsked(); must(words("Company"), "Ledger Desk", 60) }
    private func pdfShows() { must(webButton("Scan"), "PdfStudio's start page", 90) }
    private func aiShows() { must(words("TrivediAI can be wrong"), "TrivediAI", 60) }

    // MARK: - the tests

    func test01SignInHomeAndEachApp() {
        launch()
        must(web.textFields.firstMatch, "sign-in page", 60)
        sleep(2)
        shot("01-signin")
        typeSignIn("sam@example.com")
        must(home, "Home after sign-in", 60)
        sleep(2)
        shot("02-home")
        openCard("ledger"); ledgerShows(); sleep(2); shot("03-ledger")
        go("PdfStudio"); pdfShows(); sleep(2); shot("04-pdfstudio")
        go("TrivediAI"); aiShows(); sleep(2); shot("05-trivediai")
        go("Ledger Desk"); ledgerShows()                 // kept open: no password again
        XCTAssertFalse(words("Unlock your books").exists)
        if onPhone {
            app.buttons["apps-row"].tap()
            sleep(1); shot("06-apps-menu")
            app.buttons["Home"].firstMatch.tap()
        } else { go("Home") }
        must(home, "Home")
    }

    func test02BackAtEachLevel() {
        signIn(open: "/ai/e2e-files")
        must(words("Test page"), "test page", 60)
        webButton("Open a layer").tap()
        must(words("A layer is open"), "the layer")
        swipeBack()
        must(words("The layer was closed"), "Back closes what is on top first", 8)
        swipeBack()                                      // then the page's history (TrivediAI), then Home
        for _ in 0..<3 where !home.exists { swipeBack() }
        must(home, "Back ends on Home", 10)
        account()
        app.buttons["Privacy policy"].tap()
        must(app.staticTexts["Privacy policy"], "privacy page bar")
        must(words("privacy"), "privacy page", 30)
        sleep(2); shot("07-privacy")
        app.buttons["Back"].tap()
        must(home, "Back from the privacy page")
        account()
        sleep(1); shot("08-account-sheet")
        app.buttons["My account"].tap()
        must(words("Change password"), "My account", 30)
        sleep(1); shot("09-my-account")
        app.buttons["Back"].tap()
        must(home, "Back from My account")
    }

    func test03Shortcuts() {
        signIn()
        app.buttons["quick-ask"].tap()
        aiShows()
        must(app.keyboards.firstMatch, "Ask TrivediAI puts the cursor in the box", 20)
        shot("10-ask")
        hideKeyboard()
        go("Home")
        app.buttons["quick-receipt"].tap()
        unlockBooksIfAsked()
        must(words("receipt"), "Scan a receipt", 60)
        sleep(2); shot("11-receipt")
        go("Home")
        app.buttons["quick-scan"].tap()
        sleep(12); shot("12-scan")
        XCTAssertEqual(app.state, .runningForeground)
    }

    func test04DownloadsAndUpload() {
        signIn(open: "/ai/e2e-files")
        must(words("Test page"), "test page", 60)
        let saved = app.staticTexts["Saved in Files, in the Trivedi folder"]
        func download(_ control: XCUIElement, _ file: String) {
            control.tap()
            must(saved, "Saved bar for \(file)", 20)
            must(app.staticTexts.containing(NSPredicate(format: "label BEGINSWITH %@ AND label ENDSWITH %@", String(file.split(separator: ".")[0]), "." + file.split(separator: ".")[1])).firstMatch, file, 10)
        }
        download(web.links["Download the server PDF"].firstMatch, "Made up report.pdf")
        sleep(1); shot("13-saved")
        app.buttons["Open"].tap()
        sleep(3); shot("14-opened")
        app.buttons["Done"].firstMatch.tap()
        app.buttons["Close"].firstMatch.tap()
        download(webButton("Download a PDF made here"), "Made here.pdf")
        app.buttons["Close"].firstMatch.tap()
        download(webButton("Download a backup"), "books.ldbackup")
        app.buttons["Share"].firstMatch.tap()
        sleep(4); shot("15-share-sheet")
        closeShare()
        app.buttons["Close"].firstMatch.tap()

        // choose the PDF that was just saved, through the iPhone's own picker
        control("forget")
        webButton("Choose a file").tap()
        let choose = app.buttons["Choose File"].firstMatch
        if choose.waitForExistence(timeout: 8) { choose.tap() }
        sleep(4); shot("16-picker")
        let item = app.cells.containing(NSPredicate(format: "label CONTAINS[c] %@", "Made up report")).firstMatch
        if !item.waitForExistence(timeout: 8) {
            let browse = app.buttons["Browse"].firstMatch
            if browse.exists { browse.tap(); sleep(2) }
        }
        must(item, "the saved PDF in the iPhone's file picker", 12)
        diag("picker", "cell: \(item.frame) \(item.label) hittable=\(item.isHittable)")
        item.tap()
        sleep(3); shot("16b-picked")
        let open = app.buttons["Open"].firstMatch
        if open.exists && open.isHittable { diag("picker", "Open button tapped"); open.tap() }
        let got = words("Got Made up report").waitForExistence(timeout: 20)
        if !got {
            diag("upload", "the page heard: \(control("seen"))")
            diag("upload", app.debugDescription)
        }
        XCTAssertTrue(got, "the page got the file")
        print("E2E-UPLOAD ok")
        shot("17-uploaded")
    }

    /// Lines the build log keeps (ci.sh prints every E2E- line).
    private func diag(_ what: String, _ words: String) {
        for line in words.split(separator: "\n") { print("E2E-DIAG \(what): \(line)") }
    }

    private func closeShare() {
        for label in ["Close", "Cancel"] {
            let b = app.otherElements["ActivityListView"].buttons[label].firstMatch
            if b.exists { b.tap(); sleep(1); return }
        }
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.08)).tap()
        sleep(1)
    }

    func test12ShareAnswerPrintOpenPageAndSafeArea() {
        signIn(open: "/ai/e2e-files")
        must(words("Test page"), "test page", 60)
        let window = app.windows.firstMatch.frame, page = web.firstMatch.frame
        XCTAssertGreaterThan(page.minY, 15, "the page starts under the clock, not behind it")
        XCTAssertLessThan(page.maxY, window.maxY - 15, "the page ends above the home bar")

        webButton("Share an answer").tap()
        must(app.otherElements["ActivityListView"], "share sheet for an answer", 15)
        sleep(1); shot("31-share-answer")
        closeShare()

        webButton("Print this page").tap()
        let print = app.buttons["Print"].firstMatch
        let options = app.navigationBars["Options"].firstMatch
        XCTAssertTrue(print.waitForExistence(timeout: 20) || options.waitForExistence(timeout: 5), "the print screen")
        sleep(2); shot("32-print")
        let cancel = app.buttons["Cancel"].firstMatch
        if cancel.exists { cancel.tap() } else if app.buttons["Close"].firstMatch.exists { app.buttons["Close"].firstMatch.tap() } else { app.swipeDown(velocity: .fast) }
        sleep(2)

        webButton("Open page").tap()
        must(app.staticTexts["Preview"], "the preview", 15)
        must(words("Made-up web page"), "the opened page, after the site freed the file", 15)
        sleep(1); shot("33-open-page")
        app.buttons["Done"].firstMatch.tap()
        must(words("Test page"), "back on the page")
    }

    func test13MicrophoneButton() {
        signIn()
        openCard("ai"); aiShows()
        let mic = webButton("Speak instead of typing")
        guard mic.waitForExistence(timeout: 10) else { print("E2E-MIC no microphone button offered (no speech typing, AI computer off)"); return }
        mic.tap()
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        for _ in 0..<3 {
            let allow = springboard.buttons.matching(NSPredicate(format: "label == %@ OR label == %@", "Allow", "OK")).firstMatch
            if allow.waitForExistence(timeout: 5) { print("E2E-MIC asked: \(springboard.alerts.firstMatch.label)"); allow.tap() }
        }
        sleep(4); shot("34-mic")
        XCTAssertFalse(words("service-not-allowed").exists || app.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "service-not-allowed")).firstMatch.exists)
        XCTAssertEqual(app.state, .runningForeground)
        print("E2E-MIC tapped; alert now: \(app.alerts.firstMatch.exists ? app.alerts.firstMatch.label : "none")")
    }

    func test05RotateBackgroundRelaunch() {
        signIn()
        XCUIDevice.shared.orientation = .landscapeLeft
        sleep(3); shot("18-home-landscape")
        XCTAssertTrue(home.exists)
        openCard("ledger"); ledgerShows(); sleep(2); shot("19-ledger-landscape")
        XCUIDevice.shared.orientation = .portrait
        sleep(2); ledgerShows()
        go("Home"); openCard("pdf"); pdfShows()
        XCUIDevice.shared.orientation = .landscapeLeft
        sleep(3); shot("19b-pdfstudio-turned")
        if UIDevice.current.userInterfaceIdiom == .phone {
            XCTAssertLessThan(app.windows.firstMatch.frame.width, app.windows.firstMatch.frame.height, "PdfStudio stays upright on an iPhone")
        }
        XCUIDevice.shared.orientation = .portrait
        sleep(2); go("Ledger Desk"); ledgerShows()
        XCUIDevice.shared.press(.home)
        sleep(3)
        app.activate()
        ledgerShows()
        app.terminate()
        launch(reset: false)
        must(home, "still signed in after the app was closed", 60)
    }

    func test06SignOut() {
        signIn()
        account()
        app.buttons["Sign out"].firstMatch.tap()
        // (as a pop-up over the screen iOS shows only the red button; tapping outside it means "stay signed in")
        must(app.staticTexts["Sign out?"], "the question", 8)
        shot("06b-sign-out")
        let sure = app.buttons.matching(NSPredicate(format: "label == %@", "Sign out")).allElementsBoundByIndex
        sure.last?.tap()
        must(web.secureTextFields.firstMatch, "sign-in page after Sign out", 60)
        app.terminate()
        launch(reset: false)
        must(web.secureTextFields.firstMatch, "still signed out", 60)
        XCTAssertFalse(home.exists)
    }

    func test07SessionExpiryReturnsToWhereYouWere() {
        signIn()
        openCard("ledger"); ledgerShows()
        go("Home"); openCard("pdf"); pdfShows()
        control("expire")
        if onPhone { app.buttons["apps-row"].tap(); app.buttons["Account and settings"].tap() } else { account(); app.buttons["Done"].tap(); go("PdfStudio"); go("Home"); account() }
        let reload = app.buttons["Reload PdfStudio"]
        must(reload, "Reload PdfStudio", 8)
        reload.tap()
        must(web.secureTextFields.firstMatch, "sign-in page when the session ran out", 60)
        sleep(1)
        typeSignIn("sam@example.com")
        pdfShows()                                        // back to where the person was
        shot("20-back-after-signin")
    }

    func test08OfflineStartAndMidUse() {
        signIn()
        app.terminate()
        control("offline")
        launch(reset: false)
        must(home, "Home with no connection to the website", 60)
        must(app.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "is not answering")).firstMatch, "the note", 40)
        shot("21-offline-home")
        openCard("ai")
        must(app.buttons["Try again"], "offline screen in a tool", 60)
        sleep(1); shot("22-offline-tool")
        control("online")
        app.buttons["Try again"].tap()
        aiShows()
        control("offline")
        if onPhone { app.buttons["apps-row"].tap(); app.buttons["Account and settings"].tap() } else { account() }
        app.buttons["Reload TrivediAI"].tap()
        must(app.buttons["Try again"], "offline in the middle of use", 60)
        control("online")
        app.buttons["Try again"].tap()
        aiShows()
    }

    func test09DeleteMyAccountInTheApp() {
        XCTAssertEqual(control("has", "&u=delete@example.com")["has"] as? Bool, true, "the throwaway login")
        signIn("delete@example.com")
        account()                                         // tap 1
        app.buttons["Delete my account"].tap()            // tap 2
        must(words("Delete my account now"), "the delete page", 30)
        must(webButton("Continue"), "Continue", 30)
        sleep(1); shot("23-delete-account")
        webButton("Continue").tap()
        // the kept-alive sign-in page behind must not be reachable (it was: the test then typed into ITS boxes)
        XCTAssertFalse(web.textFields["Email or user name"].exists, "a hidden page's boxes are out of reach")
        let pw = web.secureTextFields.matching(NSPredicate(format: "label CONTAINS[c] %@", "Your password")).firstMatch
        must(pw, "password box")
        fill(pw, password)
        let confirm = web.textFields.matching(NSPredicate(format: "label CONTAINS[c] %@", "to confirm")).firstMatch
        must(confirm, "the confirm box")
        for _ in 0..<3 where !confirm.isHittable { web.firstMatch.swipeUp() }
        hideKeyboard()
        for _ in 0..<3 where !confirm.isHittable { web.firstMatch.swipeUp() }
        fill(confirm, "DELETE")
        hideKeyboard()
        let final = webButton("Delete my account for good")
        if !final.isHittable { web.firstMatch.swipeUp() }
        shot("24-delete-confirm")
        final.tap()
        must(words("Your account has been deleted"), "deleted", 40)
        sleep(1); shot("25-deleted")
        XCTAssertEqual(control("has", "&u=delete@example.com")["has"] as? Bool, false)
        app.buttons["Back"].tap()
        must(web.secureTextFields.firstMatch, "sign-in page after the account is gone", 60)
    }

    func test10OneAppLoginAndLargeText() {
        signIn("one@example.com", arguments: ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityL"])
        must(card("ledger"), "the outline for an app this login does not have")
        XCTAssertTrue(card("ledger").label.contains("Not turned on"), card("ledger").label)
        shot("26-home-one-app-large-text")
        account()
        sleep(1); shot("27-account-large-text")
        app.buttons["Done"].tap()
        app.terminate()
        launch(reset: false)
        aiShows()                                         // one app only: a later start opens it
    }

    func test11ShareIntoTheApp() {
        signIn(open: "/ai/e2e-files")
        must(words("Test page"), "test page", 60)
        webButton("Share words").tap()
        sleep(5); shot("28-share-words")
        let mine = app.otherElements["ActivityListView"].cells.matching(NSPredicate(format: "label == %@", "Trivedi")).firstMatch
        guard mine.waitForExistence(timeout: 8) else {
            print("E2E-SHARE not-tested: Trivedi is not listed in the simulator's share sheet of its own page")
            return
        }
        mine.tap()
        let ready = app.staticTexts.containing(NSPredicate(format: "label BEGINSWITH %@", "Ready.")).firstMatch
        must(ready, "the Share Extension", 30)
        shot("29-share-extension")
        app.buttons["Done"].firstMatch.tap()
        sleep(2)
        XCUIDevice.shared.press(.home)
        sleep(2)
        app.activate()
        let box = web.textViews.firstMatch
        must(box, "the chat box", 60)
        sleep(6)
        shot("30-shared-in-chat")
        XCTAssertTrue((box.value as? String ?? "").contains("Made-up words"), "the words are in the chat box: \(String(describing: box.value))")
        print("E2E-SHARE ok")
    }
}
