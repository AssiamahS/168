import SwiftUI
import UIKit
import UserNotifications
import WebKit

/// 168 on iPhone: the planner pages ship inside the app and run offline.
/// The plan is kept in the web view's own storage on this phone.
@main
struct HoursApp: App {
    var body: some Scene {
        WindowGroup {
            PlannerView()
                .ignoresSafeArea()
                .task { await Reminder.scheduleNightly() }
        }
    }
}

/// One repeating local notification for the nightly check-in.
enum Reminder {
    static let identifier = "nightly-checkin"
    static let hour = 21

    static func scheduleNightly() async {
        let center = UNUserNotificationCenter.current()
        let granted = (try? await center.requestAuthorization(options: [.alert, .sound])) ?? false
        guard granted else { return }

        let content = UNMutableNotificationContent()
        content.title = "Nightly check-in"
        content.body = "What got done today, and what did not? Lock it in and plan tomorrow."
        content.sound = .default

        var at = DateComponents()
        at.hour = hour
        at.minute = 0
        let trigger = UNCalendarNotificationTrigger(dateMatching: at, repeats: true)

        center.removePendingNotificationRequests(withIdentifiers: [identifier])
        try? await center.add(UNNotificationRequest(identifier: identifier, content: content, trigger: trigger))
    }
}

struct PlannerView: UIViewRepresentable {
    func makeCoordinator() -> Bridge { Bridge() }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.userContentController.add(context.coordinator, name: "native")

        let web = WKWebView(frame: .zero, configuration: config)
        let background = UIColor(named: "LaunchColor") ?? .black
        web.uiDelegate = context.coordinator
        web.isOpaque = false
        web.backgroundColor = background
        web.scrollView.backgroundColor = background
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.allowsLinkPreview = false
        context.coordinator.web = web

        if let index = Bundle.main.url(forResource: "index", withExtension: "html") {
            web.loadFileURL(index, allowingReadAccessTo: index.deletingLastPathComponent())
        }
        return web
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}
}

/// What the pages cannot do on their own inside a web view:
/// saving files, the clipboard, and confirmation prompts.
final class Bridge: NSObject, WKUIDelegate, WKScriptMessageHandler {
    weak var web: WKWebView?

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any],
              let kind = body["kind"] as? String,
              let text = body["text"] as? String else { return }

        switch kind {
        case "copy":
            UIPasteboard.general.string = text
        case "file":
            let name = (body["name"] as? String) ?? "168.txt"
            let url = FileManager.default.temporaryDirectory.appendingPathComponent(name)
            guard (try? text.write(to: url, atomically: true, encoding: .utf8)) != nil else { return }
            present(UIActivityViewController(activityItems: [url], applicationActivities: nil))
        default:
            break
        }
    }

    func webView(_ webView: WKWebView,
                 runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping (Bool) -> Void) {
        guard topController() != nil else {
            completionHandler(false)
            return
        }
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "OK", style: .destructive) { _ in completionHandler(true) })
        present(alert)
    }

    private func topController() -> UIViewController? {
        var top = web?.window?.rootViewController
        while let next = top?.presentedViewController { top = next }
        return top
    }

    private func present(_ controller: UIViewController) {
        controller.popoverPresentationController?.sourceView = web
        topController()?.present(controller, animated: true)
    }
}
