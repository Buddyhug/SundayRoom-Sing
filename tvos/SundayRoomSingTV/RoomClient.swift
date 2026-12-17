import Combine
import Foundation

struct TVPlaybackState: Codable, Equatable {
    let revision: Int
    let trackId: String?
    let queueId: String?
    let isPlaying: Bool
    let positionSec: Double
    let durationSec: Double
    let updatedAt: Double

    static let empty = TVPlaybackState(
        revision: 0,
        trackId: nil,
        queueId: nil,
        isPlaying: false,
        positionSec: 0,
        durationSec: 0,
        updatedAt: 0
    )
}

struct TVLyricLine: Decodable, Equatable, Identifiable {
    let time: Double
    let text: String

    var id: String { "\(time)-\(text)" }
}

struct TVNowPlaying: Decodable, Equatable {
    let id: String?
    let queueId: String?
    let title: String?
    let artist: String?
    let singerName: String?
    let isLocalMedia: Bool?
    let durationSec: Double?
    let lines: [TVLyricLine]?
}

private struct TVRoomSnapshot: Decodable {
    let code: String?
    let nowPlaying: TVNowPlaying?
    let playback: TVPlaybackState?
}

private struct TVIncomingMessage: Decodable {
    let type: String
    let token: String?
    let roomCode: String?
    let room: TVRoomSnapshot?
    let playback: TVPlaybackState?
    let message: String?
}

@MainActor
final class RoomClient: ObservableObject {
    @Published var serverURLText: String
    @Published var roomCode: String
    @Published private(set) var isConnected = false
    @Published private(set) var nowPlaying: TVNowPlaying?
    @Published private(set) var playback = TVPlaybackState.empty
    @Published var errorMessage: String?

    private var sessionToken: String
    private var socket: URLSessionWebSocketTask?
    private var reconnectAttempt = 0
    private var reconnectEnabled = false

    init() {
        serverURLText = UserDefaults.standard.string(forKey: "sundayroom.tv.server") ?? ""
        roomCode = UserDefaults.standard.string(forKey: "sundayroom.tv.room") ?? ""
        sessionToken = UserDefaults.standard.string(forKey: "sundayroom.tv.session") ?? ""
    }

    func connect() {
        let server = serverURLText.trimmingCharacters(in: .whitespacesAndNewlines).trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        guard let components = URLComponents(string: server),
              let scheme = components.scheme?.lowercased(),
              (scheme == "http" || scheme == "https"),
              components.host != nil else {
            errorMessage = "Enter a valid host URL, including http:// or https://."
            return
        }
        serverURLText = server
        nowPlaying = nil
        playback = .empty
        isConnected = false
        reconnectAttempt = 0
        reconnectEnabled = true
        errorMessage = "Checking host…"
        checkReadiness(server)
    }

    private func checkReadiness(_ server: String) {
        guard let healthURL = URL(string: server + "/api/health") else {
            errorMessage = "Invalid host URL."
            return
        }
        URLSession.shared.dataTask(with: healthURL) { [weak self] data, response, error in
            guard let self else { return }
            let healthy = error == nil && (response as? HTTPURLResponse)?.statusCode == 200
                && (try? JSONSerialization.jsonObject(with: data ?? Data()) as? [String: Any])?["status"] as? String == "ok"
            guard healthy else {
                Task { @MainActor in
                    self.errorMessage = "Host health check failed."
                    self.scheduleReconnect()
                }
                return
            }
            guard let capabilitiesURL = URL(string: server + "/api/capabilities") else {
                Task { @MainActor in self.errorMessage = "Invalid capabilities URL." }
                return
            }
            URLSession.shared.dataTask(with: capabilitiesURL) { [weak self] data, response, error in
                guard let self else { return }
                let body = (try? JSONSerialization.jsonObject(with: data ?? Data())) as? [String: Any]
                let capabilities = body?["capabilities"] as? [String: Any]
                let ready = error == nil && (response as? HTTPURLResponse)?.statusCode == 200
                    && capabilities?["roomSessions"] as? Bool == true
                    && capabilities?["cdgPlayback"] as? Bool == true
                Task { @MainActor in
                    if ready { self.openSocket() }
                    else {
                        self.errorMessage = "Required host capabilities unavailable."
                        self.scheduleReconnect()
                    }
                }
            }.resume()
        }.resume()
    }

    private func openSocket() {
        guard let serverURL = URL(string: serverURLText.trimmingCharacters(in: .whitespacesAndNewlines)),
              var components = URLComponents(url: serverURL, resolvingAgainstBaseURL: false) else {
            errorMessage = "Enter a valid server URL."
            return
        }

        components.scheme = serverURL.scheme == "https" ? "wss" : "ws"
        components.path = ""
        components.query = nil
        components.fragment = nil
        guard let socketURL = components.url else {
            errorMessage = "The server URL could not be opened."
            return
        }

        UserDefaults.standard.set(serverURLText, forKey: "sundayroom.tv.server")
        UserDefaults.standard.set(roomCode, forKey: "sundayroom.tv.room")
        socket?.cancel(with: .goingAway, reason: nil)
        let task = URLSession.shared.webSocketTask(with: socketURL)
        socket = task
        task.resume()
        receiveNextMessage()
        var payload: [String: Any] = ["type": "STAGE_JOIN"]
        if !roomCode.isEmpty { payload["code"] = roomCode }
        if !sessionToken.isEmpty { payload["sessionToken"] = sessionToken }
        task.send(.string(jsonString(payload))) { [weak self] error in
            Task { @MainActor [weak self] in
                if let error { self?.errorMessage = error.localizedDescription }
            }
        }
    }

    func disconnect() {
        reconnectEnabled = false
        reconnectAttempt = 0
        socket?.cancel(with: .goingAway, reason: nil)
        socket = nil
        isConnected = false
        nowPlaying = nil
        playback = .empty
    }

    private func receiveNextMessage() {
        socket?.receive { [weak self] result in
            Task { @MainActor [weak self] in
                guard let self else { return }
                switch result {
                case .failure(let error):
                    self.isConnected = false
                    self.errorMessage = error.localizedDescription
                    self.scheduleReconnect()
                case .success(let message):
                    self.handle(message)
                    self.receiveNextMessage()
                }
            }
        }
    }

    private func handle(_ message: URLSessionWebSocketTask.Message) {
        let data: Data?
        switch message {
        case .data(let value): data = value
        case .string(let value): data = value.data(using: .utf8)
        @unknown default: data = nil
        }
        guard let data, let incoming = try? JSONDecoder().decode(TVIncomingMessage.self, from: data) else { return }

        switch incoming.type {
        case "SESSION":
            if let token = incoming.token {
                sessionToken = token
                UserDefaults.standard.set(token, forKey: "sundayroom.tv.session")
            }
            if let roomCode = incoming.roomCode {
                self.roomCode = roomCode
                UserDefaults.standard.set(roomCode, forKey: "sundayroom.tv.room")
            }
        case "ROOM_STATE":
            isConnected = true
            reconnectAttempt = 0
            if let room = incoming.room {
                nowPlaying = room.nowPlaying
                playback = room.playback ?? .empty
                if let code = room.code {
                    roomCode = code
                    UserDefaults.standard.set(code, forKey: "sundayroom.tv.room")
                }
            }
        case "PLAYBACK_STATE":
            if let playback = incoming.playback { self.playback = playback }
        case "ERROR":
            isConnected = false
            nowPlaying = nil
            playback = .empty
            let message = incoming.message ?? "The room rejected the request."
            let normalized = message.lowercased()
            if normalized.contains("room") && (normalized.contains("not found") || normalized.contains("invalid")) {
                reconnectEnabled = false
            }
            errorMessage = message
        default:
            break
        }
    }

    private func scheduleReconnect() {
        guard reconnectEnabled else { return }
        let delay = min(30.0, pow(2.0, Double(min(reconnectAttempt, 5))))
        reconnectAttempt += 1
        errorMessage = "Disconnected · retrying in \(Int(delay))s"
        DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in
            guard let self, self.reconnectEnabled else { return }
            self.checkReadiness(self.serverURLText)
        }
    }

    private func send(_ payload: [String: Any]) {
        guard let socket, isConnected else { return }
        var enriched = payload
        if !sessionToken.isEmpty { enriched["sessionToken"] = sessionToken }
        socket.send(.string(jsonString(enriched))) { [weak self] error in
            if let error {
                Task { @MainActor [weak self] in self?.errorMessage = error.localizedDescription }
            }
        }
    }

    private func jsonString(_ object: [String: Any]) -> String {
        guard let data = try? JSONSerialization.data(withJSONObject: object, options: []) else { return "{}" }
        return String(decoding: data, as: UTF8.self)
    }
}
