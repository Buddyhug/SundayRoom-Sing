package com.buddyhug.sundayroomsing.tv;

import android.content.Context;
import android.content.SharedPreferences;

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
        String title = "Stage ready";
        String artist = "Choose a song from the Host Stage.";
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
    private WebSocket socket;
    private Snapshot snapshot = new Snapshot();

    RoomStageClient(Context context, Listener listener) {
        this.preferences = context.getSharedPreferences("sundayroom_tv", Context.MODE_PRIVATE);
        this.listener = listener;
    }

    void connect(String serverText, String roomCode) {
        String normalized = serverText.trim();
        if (normalized.endsWith("/")) normalized = normalized.substring(0, normalized.length() - 1);
        try {
            URI base = URI.create(normalized);
            String scheme = "https".equalsIgnoreCase(base.getScheme()) ? "wss" : "ws";
            String host = base.getHost();
            if (host == null) throw new IllegalArgumentException("Host URL is missing a hostname.");
            String port = base.getPort() >= 0 ? ":" + base.getPort() : "";
            String socketUrl = scheme + "://" + host + port;
            preferences.edit().putString("server", normalized).putString("room", roomCode.trim()).apply();
            if (socket != null) socket.cancel();
            Request request = new Request.Builder().url(socketUrl).build();
            socket = httpClient.newWebSocket(request, new StageListener(roomCode.trim()));
            listener.onStatus("Connecting to " + socketUrl);
        } catch (Exception error) {
            listener.onStatus("Connection error: " + error.getMessage());
        }
    }

    String savedServer() {
        return preferences.getString("server", "http://10.0.2.2:3000");
    }

    String savedRoom() {
        return preferences.getString("room", "");
    }

    private final class StageListener extends WebSocketListener {
        private final String requestedRoom;

        StageListener(String requestedRoom) {
            this.requestedRoom = requestedRoom;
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
                listener.onStatus("Connected · read-only stage");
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
                    listener.onSnapshot(snapshot);
                    return;
                }
                if ("PLAYBACK_STATE".equals(type)) {
                    applyPlayback(message.optJSONObject("playback"));
                    listener.onSnapshot(snapshot);
                    return;
                }
                if ("ERROR".equals(type)) listener.onStatus(message.optString("message", "The stage was rejected."));
            } catch (Exception error) {
                listener.onStatus("Invalid room message");
            }
        }

        @Override
        public void onFailure(WebSocket webSocket, Throwable throwable, Response response) {
            listener.onStatus("Stage disconnected: " + throwable.getMessage());
        }

        @Override
        public void onClosed(WebSocket webSocket, int code, String reason) {
            listener.onStatus("Stage disconnected");
        }
    }

    private void applyRoom(JSONObject room) {
        if (room == null) return;
        snapshot.roomCode = room.optString("code", snapshot.roomCode);
        JSONObject nowPlaying = room.optJSONObject("nowPlaying");
        if (nowPlaying == null) {
            snapshot.title = "Stage ready";
            snapshot.artist = "Choose a song from the Host Stage.";
            snapshot.lines.clear();
        } else {
            snapshot.title = nowPlaying.optString("title", "Stage ready");
            snapshot.artist = nowPlaying.optString("artist", "");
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
        applyPlayback(room.optJSONObject("playback"));
    }

    private void applyPlayback(JSONObject playback) {
        if (playback == null) return;
        snapshot.isPlaying = playback.optBoolean("isPlaying", false);
        snapshot.positionSec = playback.optDouble("positionSec", 0);
        snapshot.updatedAt = playback.optDouble("updatedAt", 0);
    }
}
