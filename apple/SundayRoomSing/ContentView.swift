import SwiftUI

struct ContentView: View {
    @State private var hostURL = ""
    @State private var roomCode = "KVCV"
    @State private var singerName = "Singer"
    @State private var status = "Ready"
    @State private var summary = "Waiting for a room"
    @State private var search = ""
    @State private var songs: [RoomClient.Song] = []
    @State private var youtubeQuery = ""
    @State private var youtubeResults: [RoomClient.YouTubeResult] = []
    private let client = RoomClient()

    var body: some View {
        NavigationStack {
            Form {
                Section("SundayRoom Sing") {
                    TextField("Host URL", text: $hostURL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    TextField("Room code", text: $roomCode)
                        .textInputAutocapitalization(.characters)
                    TextField("Singer name", text: $singerName)
                }
                Section {
                    Button("Join Room") { join() }
                        .accessibilityLabel("Join SundayRoom as a guest")
                    Button("Host Room") { host() }
                        .accessibilityLabel("Create a SundayRoom host room")
                    Button("Queue Demo Song") { client.queueDemoSong() }
                        .accessibilityLabel("Queue a demo song in SundayRoom")
                    Button("Disconnect", role: .destructive) {
                        client.disconnect()
                        status = "Disconnected"
                    }
                }
                Section("Song Library") {
                    TextField("Search title or artist", text: $search)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    ForEach(filteredSongs.prefix(12)) { song in
                        Button("Queue  \(song.title)\(song.artist.isEmpty ? "" : " — \(song.artist)")") {
                            client.queueSong(song)
                        }
                        .accessibilityLabel("Queue \(song.title)")
                    }
                    if songs.isEmpty { Text("Join a room to load its local song library.").foregroundStyle(.secondary) }
                }
                Section("Authorized YouTube Import") {
                    TextField("Search song or artist", text: $youtubeQuery)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    Button("Search YouTube") { client.searchYouTube(youtubeQuery) }
                    ForEach(youtubeResults.prefix(5)) { result in
                        Button("Import & Queue  \(result.title) · \(result.uploader)") {
                            client.importYouTube(result)
                        }
                    }
                    Text("Downloads are handled by the host for local playback; no embedded feed or ad-blocker is provided.")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                Section("Room") {
                    Text(summary)
                    Text(status)
                        .foregroundStyle(.secondary)
                }
            }
            .navigationTitle("SundayRoom Sing")
            .onAppear {
                client.onStatus = { message in status = message }
                client.onRoomSummary = { room in
                    summary = "Room \(room.code) · \(room.title) · \(room.queuedCount) queued · \(room.guestCount) guests"
                }
                client.onCatalog = { songs = $0 }
                client.onYouTubeResults = { results, error in
                    youtubeResults = results
                    if let error { status = error }
                }
            }
        }
    }

    private func join() {
        client.joinGuest(server: hostURL, room: roomCode, singer: singerName)
    }

    private func host() {
        client.createHost(server: hostURL, room: roomCode)
    }

    private var filteredSongs: [RoomClient.Song] {
        let query = search.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !query.isEmpty else { return songs }
        return songs.filter { ("\($0.title) \($0.artist)").lowercased().contains(query) }
    }
}
