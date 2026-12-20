import Foundation

final class RoomClient: NSObject {
    struct Song: Identifiable {
        let id: String
        let title: String
        let artist: String
    }

    struct YouTubeResult: Identifiable {
        let id: String
        let title: String
        let uploader: String
        let url: String
    }

    struct RoomSummary {
        let code: String
        let title: String
        let artist: String
        let queuedCount: Int
        let guestCount: Int
    }

    var onStatus: ((String) -> Void)?
    var onRoomSummary: ((RoomSummary) -> Void)?
    var onCatalog: (([Song]) -> Void)?
    var onYouTubeResults: (([YouTubeResult], String?) -> Void)?

    private var task: URLSessionWebSocketTask?
    private var serverURL = ""
    private var roomCode = ""
    private var singerName = "Singer"
    private var requestedAction = "GUEST_JOIN"
    private var reconnectAttempt = 0
    private var reconnectEnabled = false
    private var roomReady = false
    private var generation = UUID()
    private let defaults = UserDefaults.standard

    private func report(_ message: String) {
        DispatchQueue.main.async { [weak self] in self?.onStatus?(message) }
    }

    private func normalizedServer(_ value: String) -> String? {
        let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines).trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        guard let components = URLComponents(string: trimmed),
              let scheme = components.scheme?.lowercased(),
              (scheme == "http" || scheme == "https"),
              components.host != nil else { return nil }
        return trimmed
    }

    func joinGuest(server: String, room: String, singer: String) {
        guard let normalized = normalizedServer(server) else {
            report("Enter a valid host URL, including http:// or https://")
            return
        }
        serverURL = normalized
        roomCode = room.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        singerName = singer.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "Singer" : singer
        requestedAction = "GUEST_JOIN"
        roomReady = false
        if defaults.string(forKey: "roomCode") != roomCode { defaults.removeObject(forKey: "sessionToken") }
        defaults.set(roomCode, forKey: "roomCode")
        reconnectEnabled = true
        reconnectAttempt = 0
        generation = UUID()
        checkReadiness(generation)
    }

    func createHost(server: String, room: String) {
        guard let normalized = normalizedServer(server) else {
            report("Enter a valid host URL, including http:// or https://")
            return
        }
        serverURL = normalized
        roomCode = room.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        requestedAction = "HOST_CREATE_ROOM"
        roomReady = false
        if defaults.string(forKey: "roomCode") != roomCode { defaults.removeObject(forKey: "sessionToken") }
        defaults.set(roomCode, forKey: "roomCode")
        reconnectEnabled = true
        reconnectAttempt = 0
        generation = UUID()
        checkReadiness(generation)
    }

    func queueDemoSong() {
        guard task != nil, roomReady else {
            report("Join a room before queueing a song.")
            return
        }
        sendPayload([
            "type": "QUEUE_SONG",
            "songId": "party-in-the-usa",
            "singerName": singerName
        ], failurePrefix: "Queue error")
    }

    func queueSong(_ song: Song) {
        guard task != nil, roomReady else {
            report("Join a room before queueing a song.")
            return
        }
        sendPayload(["type": "QUEUE_SONG", "songId": song.id, "title": song.title, "artist": song.artist, "singerName": singerName], failurePrefix: "Queue error")
    }

    func searchYouTube(_ query: String) {
        guard task != nil, roomReady else {
            report("Join a room before searching YouTube")
            return
        }
        guard let url = URL(string: serverURL + "/api/downloader/search?q=" + (query.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? "")) else {
            report("Invalid YouTube search request")
            return
        }
        var request = URLRequest(url: url)
        request.setValue(defaults.string(forKey: "sessionToken") ?? "", forHTTPHeaderField: "X-SundayRoom-Session")
        report("Searching YouTube on the host PC…")
        URLSession.shared.dataTask(with: request) { [weak self] data, response, error in
            guard let self else { return }
            guard error == nil, let data,
                  let body = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
                DispatchQueue.main.async { self.onYouTubeResults?([], "YouTube search is unavailable") }
                return
            }
            let http = response as? HTTPURLResponse
            if http?.statusCode != 200 {
                DispatchQueue.main.async { self.onYouTubeResults?([], body["error"] as? String ?? "YouTube search failed") }
                return
            }
            let results = (body["results"] as? [[String: Any]] ?? []).compactMap { item -> YouTubeResult? in
                guard let id = item["id"] as? String, let url = item["url"] as? String else { return nil }
                return YouTubeResult(id: id, title: item["title"] as? String ?? "Untitled", uploader: item["uploader"] as? String ?? "YouTube", url: url)
            }
            DispatchQueue.main.async { self.onYouTubeResults?(results, nil) }
        }.resume()
    }

    func importYouTube(_ result: YouTubeResult) {
        guard task != nil, roomReady else {
            report("Join a room before importing a song")
            return
        }
        guard let url = URL(string: serverURL + "/api/downloader/fetch") else { report("Invalid import request"); return }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue(defaults.string(forKey: "sessionToken") ?? "", forHTTPHeaderField: "X-SundayRoom-Session")
        request.httpBody = try? JSONSerialization.data(withJSONObject: ["queryOrUrl": result.url, "mode": "video", "roomCode": roomCode, "singerName": singerName, "autoQueue": true])
        report("Starting local import…")
        URLSession.shared.dataTask(with: request) { [weak self] data, response, error in
            guard let self else { return }
            let body = (try? JSONSerialization.jsonObject(with: data ?? Data())) as? [String: Any]
            let success = (response as? HTTPURLResponse)?.statusCode == 202
            let message = error == nil && success ? "Download started; it will queue when ready." : (body?["error"] as? String ?? "Import failed")
            self.report(message)
            if success, let jobId = body?["jobId"] as? String { self.pollImport(jobId, attempt: 0) }
        }.resume()
    }

    private func pollImport(_ jobId: String, attempt: Int) {
        guard attempt < 120,
              let url = URL(string: serverURL + "/api/downloader/" + (jobId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? jobId)) else {
            report("Download status unavailable; check the Host Stage queue.")
            return
        }
        var request = URLRequest(url: url)
        request.setValue(defaults.string(forKey: "sessionToken") ?? "", forHTTPHeaderField: "X-SundayRoom-Session")
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) { [weak self] in
            guard let self else { return }
            URLSession.shared.dataTask(with: request) { [weak self] data, response, error in
                guard let self else { return }
                let body = (try? JSONSerialization.jsonObject(with: data ?? Data())) as? [String: Any]
                guard error == nil, (response as? HTTPURLResponse)?.statusCode == 200,
                      let status = body?["status"] as? String else {
                    self.report("Download status unavailable; check the Host Stage queue.")
                    return
                }
                let progress = body?["progress"] as? Int ?? 0
                if status == "ready" {
                    self.report("Imported and queued locally: \(body?["title"] as? String ?? "song")")
                } else if status == "error" || status == "cancelled" {
                    self.report(body?["error"] as? String ?? "The local import failed.")
                } else {
                    self.report("Downloading locally: \(progress)%")
                    self.pollImport(jobId, attempt: attempt + 1)
                }
            }.resume()
        }
    }

    func disconnect() {
        reconnectEnabled = false
        roomReady = false
        generation = UUID()
        task?.cancel(with: .goingAway, reason: nil)
        task = nil
        report("Disconnected")
    }

    private func open(_ expectedGeneration: UUID) {
        guard var components = URLComponents(string: serverURL), let host = components.host else {
            report("Invalid host URL")
            return
        }
        components.scheme = components.scheme == "https" ? "wss" : "ws"
        components.path = ""
        components.query = nil
        components.fragment = nil
        guard let socketURL = components.url else {
            report("Invalid WebSocket URL")
            return
        }
        _ = host
        task?.cancel()
        task = URLSession.shared.webSocketTask(with: socketURL)
        task?.resume()
        report("Connecting…")
        sendJoin()
        receive(expectedGeneration)
    }

    private func checkReadiness(_ expectedGeneration: UUID) {
        guard expectedGeneration == generation else { return }
        guard let healthURL = URL(string: serverURL + "/api/health") else {
            report("Invalid host URL")
            return
        }
        report("Checking host…")
        URLSession.shared.dataTask(with: healthURL) { [weak self] data, response, error in
            guard let self, expectedGeneration == self.generation else { return }
            guard error == nil, let http = response as? HTTPURLResponse, http.statusCode == 200,
                  let data,
                  let health = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  (health["status"] as? String) == "ok" else {
                self.report("Host health check failed")
                return
            }
            guard let capabilitiesURL = URL(string: self.serverURL + "/api/capabilities") else {
                self.report("Invalid capabilities URL")
                return
            }
            URLSession.shared.dataTask(with: capabilitiesURL) { [weak self] data, response, error in
                guard let self, expectedGeneration == self.generation else { return }
                guard error == nil, let http = response as? HTTPURLResponse, http.statusCode == 200,
                      let data,
                      let body = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                      let capabilities = body["capabilities"] as? [String: Any],
                      capabilities["roomSessions"] as? Bool == true,
                      capabilities["cdgPlayback"] as? Bool == true else {
                    self.report("Required host capabilities unavailable")
                    return
                }
                self.open(expectedGeneration)
            }.resume()
        }.resume()
    }

    private func sendJoin() {
        var payload: [String: Any] = ["type": requestedAction]
        if !roomCode.isEmpty { payload["code"] = roomCode }
        if requestedAction == "GUEST_JOIN" { payload["name"] = singerName }
        sendPayload(payload, failurePrefix: "Join error")
    }

    private func sendPayload(_ payload: [String: Any], failurePrefix: String) {
        var enriched = payload
        if let token = defaults.string(forKey: "sessionToken"), !token.isEmpty { enriched["sessionToken"] = token }
        guard let data = try? JSONSerialization.data(withJSONObject: enriched), let text = String(data: data, encoding: .utf8) else { return }
        task?.send(.string(text)) { [weak self] error in
            if let error { self?.report("\(failurePrefix): \(error.localizedDescription)") }
        }
    }

    private func receive(_ expectedGeneration: UUID) {
        task?.receive { [weak self] result in
            guard let self, expectedGeneration == self.generation else { return }
            switch result {
            case .failure(let error):
                self.roomReady = false
                self.report("Disconnected: \(error.localizedDescription)")
                self.scheduleReconnect(expectedGeneration)
            case .success(let message):
                self.handle(message)
                self.receive(expectedGeneration)
            }
        }
    }

    private func handle(_ message: URLSessionWebSocketTask.Message) {
        let data: Data?
        switch message {
        case .string(let text): data = text.data(using: .utf8)
        case .data(let bytes): data = bytes
        @unknown default: data = nil
        }
        guard let data, let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any], let type = json["type"] as? String else { return }
        if type == "SESSION", let token = json["token"] as? String { defaults.set(token, forKey: "sessionToken"); report("Connected as \(json["role"] as? String ?? "guest")") }
        if type == "ROOM_STATE", let room = json["room"] as? [String: Any] {
            roomReady = true
            emitSummary(room)
            if let catalog = json["catalog"] as? [[String: Any]] {
                let songs = catalog.compactMap { item -> Song? in
                    guard let id = item["id"] as? String, !id.isEmpty else { return nil }
                    return Song(id: id, title: item["title"] as? String ?? "Untitled", artist: item["artist"] as? String ?? "")
                }
                DispatchQueue.main.async { [weak self] in self?.onCatalog?(songs) }
            }
        }
        if type == "ERROR" {
            roomReady = false
            let message = json["message"] as? String ?? "Room rejected the connection"
            let normalized = message.lowercased()
            if normalized.contains("room") && (normalized.contains("not found") || normalized.contains("invalid")) {
                reconnectEnabled = false
                defaults.removeObject(forKey: "sessionToken")
                report("Room is no longer available. Re-enter the room details.")
            } else {
                report(message)
            }
        }
    }

    private func emitSummary(_ room: [String: Any]) {
        let nowPlaying = room["nowPlaying"] as? [String: Any]
        let summary = RoomSummary(code: room["code"] as? String ?? roomCode, title: nowPlaying?["title"] as? String ?? "Waiting for a song", artist: nowPlaying?["artist"] as? String ?? "", queuedCount: (room["queue"] as? [Any])?.count ?? 0, guestCount: (room["guests"] as? [String: Any])?.count ?? 0)
        onRoomSummary?(summary)
    }

    private func scheduleReconnect(_ expectedGeneration: UUID) {
        guard reconnectEnabled, expectedGeneration == generation else { return }
        let delay = min(30.0, pow(2.0, Double(min(reconnectAttempt, 5))))
        reconnectAttempt += 1
        report("Reconnecting in \(Int(delay))s")
        DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in self?.checkReadiness(expectedGeneration) }
    }
}
