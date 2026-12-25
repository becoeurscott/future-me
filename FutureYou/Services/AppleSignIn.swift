import AuthenticationServices
import Foundation
import Security
import UIKit

enum SignInError: LocalizedError {
    case cancelled
    case appleFailed
    case rejected
    case offline
    case server(Int)

    /// One line for the person using the app. Nil when they closed Apple's sheet themselves.
    var errorDescription: String? {
        switch self {
        case .cancelled: nil
        case .appleFailed: "Apple couldn't sign you in. Check that this iPhone is signed in to an Apple Account, then try again."
        case .rejected: "The sign-in wasn't accepted. Please try again."
        case .offline: "Couldn't reach the server. Check your connection and try again."
        case .server(let status): "Something went wrong on our side (\(status)). Please try again."
        }
    }
}

/// Shows Apple's sign-in sheet and returns the identity token the server checks.
/// No name or email is requested: the app asks for a first name itself.
@MainActor
final class AppleSignIn: NSObject, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    /// Keeps the request alive while Apple's sheet is open.
    private static var current: AppleSignIn?
    private var continuation: CheckedContinuation<String, Error>?

    static func identityToken() async throws -> String {
        guard current == nil else { throw SignInError.cancelled }
        let request = AppleSignIn()
        current = request
        defer { current = nil }
        return try await request.run()
    }

    private func run() async throws -> String {
        try await withCheckedThrowingContinuation { continuation in
            self.continuation = continuation
            let controller = ASAuthorizationController(authorizationRequests: [ASAuthorizationAppleIDProvider().createRequest()])
            controller.delegate = self
            controller.presentationContextProvider = self
            controller.performRequests()
        }
    }

    private func finish(_ result: Result<String, Error>) {
        continuation?.resume(with: result)
        continuation = nil
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
              let data = credential.identityToken,
              let token = String(data: data, encoding: .utf8) else {
            finish(.failure(SignInError.appleFailed))
            return
        }
        finish(.success(token))
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        let cancelled = (error as? ASAuthorizationError)?.code == .canceled
        finish(.failure(cancelled ? SignInError.cancelled : SignInError.appleFailed))
    }

    func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows)
        return windows.first(where: \.isKeyWindow) ?? windows.first ?? ASPresentationAnchor()
    }
}

/// The signed-in account on the Future You server.
enum ServerAccount {
    static let baseURL = URL(string: "https://future-me-app.api.ebenezerdreamstudio.com")!

    /// Signs in with Apple and keeps the server's session on this phone.
    static func signIn() async throws {
        let identityToken = try await AppleSignIn.identityToken()
        var request = URLRequest(url: baseURL.appendingPathComponent("auth/apple"))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode(["identityToken": identityToken])
        let (data, status) = try await send(request)
        guard status == 200 else { throw status == 401 ? SignInError.rejected : SignInError.server(status) }

        struct Reply: Decodable { let token: String }
        guard let reply = try? JSONDecoder().decode(Reply.self, from: data), SessionStore.save(reply.token) else {
            throw SignInError.server(status)
        }
    }

    /// Deletes the account and everything the server stores for it.
    /// Does nothing when this phone never signed in. An expired session asks for Apple sign-in once more.
    static func delete() async throws {
        guard let token = SessionStore.token else { return }
        var status = try await requestDeletion(token)
        if status == 401 {
            try await signIn()
            guard let renewed = SessionStore.token else { throw SignInError.rejected }
            status = try await requestDeletion(renewed)
        }
        guard status == 200 else { throw SignInError.server(status) }
        SessionStore.clear()
    }

    private static func requestDeletion(_ token: String) async throws -> Int {
        var request = URLRequest(url: baseURL.appendingPathComponent("account"))
        request.httpMethod = "DELETE"
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        return try await send(request).1
    }

    private static func send(_ request: URLRequest) async throws -> (Data, Int) {
        var request = request
        request.timeoutInterval = 30
        do {
            let (data, response) = try await URLSession.shared.data(for: request)
            return (data, (response as? HTTPURLResponse)?.statusCode ?? 0)
        } catch {
            throw SignInError.offline
        }
    }
}

/// Keeps the session token in the Keychain, on this phone only.
enum SessionStore {
    private static let item: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "com.futureyou.app.session",
        kSecAttrAccount as String: "server"
    ]

    static var token: String? {
        var query = item
        query[kSecReturnData as String] = true
        var result: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess, let data = result as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func save(_ token: String) -> Bool {
        clear()
        var query = item
        query[kSecValueData as String] = Data(token.utf8)
        query[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        return SecItemAdd(query as CFDictionary, nil) == errSecSuccess
    }

    static func clear() {
        SecItemDelete(item as CFDictionary)
    }
}
