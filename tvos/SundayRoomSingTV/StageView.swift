import AVFoundation
import AVKit
import SwiftUI

struct StageView: View {
    @StateObject private var client = RoomClient()
    @State private var player = AVPlayer()
    @State private var selectedLyric = "Waiting for the room to start."
    @State private var mediaStatus = "Waiting for authorized local media"

    private let clock = Timer.publish(every: 1, on: .main, in: .common).autoconnect()

    var body: some View {
        ZStack {
            LinearGradient(colors: [Color(red: 0.03, green: 0.04, blue: 0.08), Color(red: 0.12, green: 0.08, blue: 0.22)], startPoint: .topLeading, endPoint: .bottomTrailing)
                .ignoresSafeArea()
            if client.isConnected {
                stage
            } else {
                setup
            }
        }
        .onReceive(clock) { _ in updateClock() }
        .onChange(of: client.nowPlaying?.queueId) { _ in loadCurrentMedia() }
        .onChange(of: client.playback) { _ in syncPlayerToRoomClock() }
        .onReceive(NotificationCenter.default.publisher(for: .AVPlayerItemFailedToPlayToEndTime)) { notification in
            guard let item = notification.object as? AVPlayerItem, item === player.currentItem else { return }
            markMediaUnavailable()
        }
        .alert("SundayRoom Sing", isPresented: Binding(get: { client.errorMessage != nil }, set: { if !$0 { client.errorMessage = nil } })) {
            Button("OK") { client.errorMessage = nil }
        } message: {
            Text(client.errorMessage ?? "")
        }
    }

    private var setup: some View {
        VStack(alignment: .leading, spacing: 24) {
            Text("SundayRoom Sing")
                .font(.system(size: 64, weight: .black, design: .rounded))
            Text("Apple TV Stage")
                .font(.title2.weight(.semibold))
                .foregroundStyle(.cyan)
            Text("Connect this Apple TV to the SundayRoom host on the same LAN. The TV is the stage; phones remain guest remotes.")
                .font(.title3)
                .foregroundStyle(.secondary)
                .frame(maxWidth: 900, alignment: .leading)
            TextField("Host URL", text: $client.serverURLText)
                .textFieldStyle(.roundedBorder)
            TextField("Room code (optional for a new room)", text: $client.roomCode)
                .textFieldStyle(.roundedBorder)
            Button("Start Stage") { client.connect() }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
        }
        .padding(80)
    }

    private var stage: some View {
        VStack(alignment: .leading, spacing: 24) {
            HStack {
                Text("SUNDAYROOM SING")
                    .font(.headline.weight(.black))
                    .foregroundStyle(.cyan)
                Spacer()
                Text("Room \(client.roomCode)")
                    .font(.headline.monospaced())
                Circle()
                    .fill(.green)
                    .frame(width: 12, height: 12)
            }
            Spacer()
            Text(client.nowPlaying?.title ?? "Stage ready")
                .font(.system(size: 58, weight: .black, design: .rounded))
                .lineLimit(2)
                .accessibilityLabel("Current song title")
            Text(client.nowPlaying?.artist ?? "Choose a song from the host or Guest Remote.")
                .font(.title2)
                .foregroundStyle(.secondary)
                .accessibilityLabel("Current song artist")
            Text(client.nowPlaying?.isLocalMedia == true
                 ? mediaStatus
                 : "METADATA ONLY · Host Stage playback remains authoritative")
                .font(.caption.weight(.semibold))
                .foregroundStyle(mediaStatus.contains("UNAVAILABLE") ? .orange : client.nowPlaying?.isLocalMedia == true ? .green : .secondary)
                .accessibilityLabel("Media playback availability")
            Text(client.nowPlaying?.singerName.map { "Now singing: \($0)" } ?? "Waiting for the next singer")
                .font(.headline)
                .foregroundStyle(.cyan)
                .accessibilityLabel("Current singer")
            Text(selectedLyric)
                .font(.system(size: 42, weight: .bold, design: .rounded))
                .minimumScaleFactor(0.6)
                .frame(maxWidth: 1200, alignment: .leading)
                .accessibilityLabel("Current lyric")
            Text(nextLyric)
                .font(.title3)
                .foregroundStyle(.secondary)
                .lineLimit(1)
                .accessibilityLabel("Next lyric")
            Text("Playback follows the Host Stage over the room clock.")
                .font(.caption)
                .foregroundStyle(.secondary)
            Text(client.playback.isPlaying ? "Playback clock live" : "Playback paused")
                .font(.caption)
                .foregroundStyle(.secondary)
                .accessibilityLabel("Playback and connection state")
            Spacer()
        }
        .padding(72)
    }

    private func loadCurrentMedia() {
        guard let current = client.nowPlaying,
              current.isLocalMedia == true,
              let id = current.id,
              let baseURL = URL(string: client.serverURLText.trimmingCharacters(in: .whitespacesAndNewlines)) else {
            mediaStatus = "Metadata only · Host Stage playback remains authoritative"
            player.pause()
            player.replaceCurrentItem(with: nil)
            return
        }
        let encodedId = id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? id
        mediaStatus = "LOCAL MEDIA · loading"
        player.replaceCurrentItem(with: AVPlayerItem(url: baseURL.appendingPathComponent("media/\(encodedId)")))
        syncPlayerToRoomClock()
    }

    private func syncPlayerToRoomClock() {
        guard client.nowPlaying?.isLocalMedia == true else { return }
        if player.currentItem?.status == .failed {
            markMediaUnavailable()
            return
        }
        let target = client.playback.positionSec + (client.playback.isPlaying ? max(0, Date().timeIntervalSince1970 * 1000 - client.playback.updatedAt) / 1000 : 0)
        if target.isFinite, abs(player.currentTime().seconds - target) > 0.35 {
            player.seek(to: CMTime(seconds: max(0, target), preferredTimescale: 600))
        }
        if client.playback.isPlaying { player.play() } else { player.pause() }
    }

    private func markMediaUnavailable() {
        mediaStatus = "MEDIA UNAVAILABLE · Host Stage continues"
        player.pause()
    }

    private func updateClock() {
        guard let current = client.nowPlaying else {
            selectedLyric = "Waiting for the room to start."
            return
        }
        let calculatedPosition = client.playback.positionSec + (client.playback.isPlaying ? max(0, Date().timeIntervalSince1970 * 1000 - client.playback.updatedAt) / 1000 : 0)
        let position = current.isLocalMedia == true && player.currentTime().seconds.isFinite
            ? player.currentTime().seconds
            : calculatedPosition
        selectedLyric = current.lines?.last(where: { $0.time <= position })?.text ?? current.lines?.first?.text ?? "Take the stage."
        syncPlayerToRoomClock()
    }

    private var nextLyric: String {
        guard let current = client.nowPlaying else { return "" }
        let calculatedPosition = client.playback.positionSec + (client.playback.isPlaying ? max(0, Date().timeIntervalSince1970 * 1000 - client.playback.updatedAt) / 1000 : 0)
        let position = current.isLocalMedia == true && player.currentTime().seconds.isFinite
            ? player.currentTime().seconds
            : calculatedPosition
        return current.lines?.first(where: { $0.time > position + 0.25 })?.text.map { "Next: \($0)" } ?? "Next lyric will appear here"
    }
}
