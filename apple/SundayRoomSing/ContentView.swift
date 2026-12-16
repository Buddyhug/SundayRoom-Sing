import SwiftUI

struct ContentView: View {
    @State private var hostURL = "http://192.168.1.234:3100"
    @State private var roomCode = "KVCV"
    @State private var singerName = "Singer"
    @State private var status = "Ready"
    @State private var summary = "Waiting for a room"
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
            }
        }
    }

    private func join() {
        client.joinGuest(server: hostURL, room: roomCode, singer: singerName)
    }

    private func host() {
        client.createHost(server: hostURL, room: roomCode)
    }
}
