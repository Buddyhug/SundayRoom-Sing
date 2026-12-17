package com.buddyhug.sundayroomsing.tv;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;

import org.json.JSONArray;
import org.json.JSONObject;

import java.net.URI;
import java.util.ArrayList;
import java.util.List;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;

final class RoomStageClient {
    static final class LyricLine {
        final double time;
        final String text;

        LyricLine(double time, String text) {
            this.time = time;
            this.text = text;
        }
    }

    static final class Snapshot {
        String roomCode = "";
        String mediaId = "";
        String title = "Stage ready";
        String artist = "Choose a song from the Host Stage.";
        String singerName = "";
        boolean isLocalMedia;
        boolean isPlaying;
        double positionSec;
        double updatedAt;
        final List<LyricLine> lines = new ArrayList<>();
    }

    interface Listener {
        void onSnapshot(Snapshot snapshot);
        void onStatus(String status);
    }

    private final OkHttpClient httpClient = new OkHttpClient();
    private final SharedPreferences preferences;
    private final Listener listener;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private WebSocket socket;
    private Snapshot snapshot = new Snapshot();
    private String server = "";
    private String room = "";
    private boolean reconnectEnabled;
    private boolean reconnectScheduled;
    private int reconnectAttempt;
    private long connectionGeneration;
    private long playbackRevision = -1;

    RoomStageClient(Context context, Listener listener) {
        this.preferences = context.getSharedPreferences("sundayroom_tv", Context.MODE_PRIVATE);
        this.listener = listener;
    }

    void connect(String serverText, String roomCode) {
        String normalized = serverText.trim();
        if (normalized.endsWith("/")) normalized = normalized.substring(0, normalized.length() - 1);
        preferences.edit().remove("session").apply();
        server = normalized;
        room = roomCode.trim();
        snapshot = new Snapshot();
        playbackRevision = -1;
        reconnectEnabled = true;
        reconnectScheduled = false;
        reconnectAttempt = 0;
        connectionGeneration++;
        handler.removeCallbacksAndMessages(null);
        if (socket != null) socket.cancel();
        socket = null;
        open(connectionGeneration);
    }

    void disconnect() {
        reconnectEnabled = false;
        reconnectScheduled = false;
        connectionGeneration++;
        handler.removeCallbacksAndMessages(null);
        if (socket != null) {
            socket.cancel();
            socket = null;
        }
        listener.onStatus("Stage disconnected");
    }

    private void open(long generation) {
        try {
            URI base = URI.create(server);
            String scheme = "https".equalsIgnoreCase(base.getScheme()) ? "wss" : "ws";
            String host = base.getHost();
            if (host == null) throw new IllegalArgumentException("Host URL is missing a hostname.");
            String port = base.getPort() >= 0 ? ":" + base.getPort() : "";
            String socketUrl = scheme + "://" + host + port;
            preferences.edit().putString("server", server).putString("room", room).apply();
            if (socket != null) socket.cancel();
            Request request = new Request.Builder().url(socketUrl).build();
            socket = httpClient.newWebSocket(request, new StageListener(room, generation));
            listener.onStatus("Connecting to " + socketUrl);
        } catch (Exception error) {
            listener.onStatus("Connection error: " + error.getMessage());
            scheduleReconnect(generation);
        }
    }

    private void scheduleReconnect(long generation) {
        if (!reconnectEnabled || reconnectScheduled || generation != connectionGeneration) return;
        reconnectScheduled = true;
        long delay = Math.min(30000L, 1000L * (1L << Math.min(reconnectAttempt, 5)));
        reconnectAttempt++;
        listener.onStatus("Stage disconnected · retrying in " + (delay / 1000) + "s");
        handler.postDelayed(() -> {
            reconnectScheduled = false;
            open(generation);
        }, delay);
    }

    String savedServer() {
        return preferences.getString("server", "");
    }

    String savedRoom() {
        return preferences.getString("room", "");
    }

    private final class StageListener extends WebSocketListener {
        private final String requestedRoom;
        private final long generation;

        StageListener(String requestedRoom, long generation) {
            this.requestedRoom = requestedRoom;
            this.generation = generation;
        }

        @Override
        public void onOpen(WebSocket webSocket, Response response) {
            JSONObject join = new JSONObject();
            try {
                join.put("type", "STAGE_JOIN");
                if (!requestedRoom.isEmpty()) join.put("code", requestedRoom);
                String token = preferences.getString("session", "");
                if (!token.isEmpty()) join.put("sessionToken", token);
                webSocket.send(join.toString());
                reconnectAttempt = 0;
                listener.onStatus("Connected · joining room");
            } catch (Exception error) {
                listener.onStatus("Could not join stage: " + error.getMessage());
            }
        }

        @Override
        public void onMessage(WebSocket webSocket, String text) {
            try {
                JSONObject message = new JSONObject(text);
                String type = message.optString("type");
                if ("SESSION".equals(type)) {
                    String token = message.optString("token", "");
                    if (!token.isEmpty()) preferences.edit().putString("session", token).apply();
                    return;
                }
                if ("ROOM_STATE".equals(type)) {
                    applyRoom(message.optJSONObject("room"));
                    listener.onStatus("Connected · read-only stage · room " + snapshot.roomCode);
                    listener.onSnapshot(snapshot);
                    return;
                }
                if ("PLAYBACK_STATE".equals(type)) {
                    applyPlayback(message.optJSONObject("playback"));
                    listener.onSnapshot(snapshot);
                    return;
                }
                if ("ERROR".equals(type)) {
                    String errorMessage = message.optString("message", "The stage was rejected.");
                    listener.onStatus(errorMessage);
                    String normalizedError = errorMessage.toLowerCase(java.util.Locale.US);
                    if (normalizedError.contains("room") && (normalizedError.contains("not found") || normalizedError.contains("invalid"))) {
                        reconnectEnabled = false;
                        reconnectScheduled = false;
                        handler.removeCallbacksAndMessages(null);
                        webSocket.close(1000, "room requires setup");
                    } else if (normalizedError.contains("session")
                            && normalizedError.contains("valid")) {
                        preferences.edit().remove("session").apply();
                        webSocket.close(1000, "refresh stage session");
                    }
                }
            } catch (Exception error) {
                listener.onStatus("Invalid room message");
            }
        }

        @Override
        public void onFailure(WebSocket webSocket, Throwable throwable, Response response) {
            if (generation != connectionGeneration) return;
            String detail = throwable == null || throwable.getMessage() == null || throwable.getMessage().isEmpty()
                    ? "check the host URL, Windows firewall, and private LAN"
                    : throwable.getMessage();
            listener.onStatus("Stage disconnected: " + detail);
            scheduleReconnect(generation);
        }

        @Override
        public void onClosed(WebSocket webSocket, int code, String reason) {
            if (generation != connectionGeneration) return;
            listener.onStatus("Stage disconnected");
            scheduleReconnect(generation);
        }
    }

    private void applyRoom(JSONObject room) {
        if (room == null) return;
        String nextRoomCode = room.optString("code", snapshot.roomCode);
        if (!nextRoomCode.equals(snapshot.roomCode)) playbackRevision = -1;
        snapshot.roomCode = nextRoomCode;
        JSONObject nowPlaying = room.optJSONObject("nowPlaying");
        if (nowPlaying == null) {
            snapshot.mediaId = "";
            snapshot.isLocalMedia = false;
            snapshot.title = "Stage ready";
            snapshot.artist = "Choose a song from the Host Stage.";
            snapshot.singerName = "";
            snapshot.lines.clear();
        } else {
            snapshot.mediaId = nowPlaying.optString("id", "");
            snapshot.title = nowPlaying.optString("title", "Stage ready");
            snapshot.artist = nowPlaying.optString("artist", "");
            snapshot.singerName = nowPlaying.optString("singerName", "");
            snapshot.isLocalMedia = nowPlaying.optBoolean("isLocalMedia", false);
            snapshot.lines.clear();
            JSONArray lines = nowPlaying.optJSONArray("lines");
            if (lines != null) {
                for (int index = 0; index < lines.length(); index++) {
                    JSONObject line = lines.optJSONObject(index);
                    if (line != null) snapshot.lines.add(new LyricLine(line.optDouble("time", 0), line.optString("text", "")));
                }
            }
        }
        JSONObject playback = room.optJSONObject("playback");
        if (playback == null) {
            snapshot.isPlaying = false;
            snapshot.positionSec = 0;
            snapshot.updatedAt = 0;
        } else {
            applyPlayback(playback);
        }
    }

    private void applyPlayback(JSONObject playback) {
        if (playback == null) return;
        long revision = playback.optLong("revision", -1);
        if (revision >= 0 && revision < playbackRevision) return;
        if (revision >= 0) playbackRevision = revision;
        snapshot.isPlaying = playback.optBoolean("isPlaying", false);
        snapshot.positionSec = playback.optDouble("positionSec", 0);
        snapshot.updatedAt = playback.optDouble("updatedAt", 0);
    }
}
