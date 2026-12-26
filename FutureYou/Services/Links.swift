import Foundation

/// The app's pages on the web.
enum Links {
    static let site = URL(string: "https://morrowme.ebenezerdreamstudio.com")!
    static let terms = site.appending(path: "terms")
    static let privacy = site.appending(path: "privacy")
    static let support = site.appending(path: "support")
}
