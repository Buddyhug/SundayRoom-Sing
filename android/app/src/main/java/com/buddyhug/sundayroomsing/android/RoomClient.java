package com.buddyhug.sundayroomsing.android;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;

import org.json.JSONObject;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.MediaType;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;

final class RoomClient {
    static final class Song {
        final String id;
        final String title;
        final String artist;

        Song(String id, String title, String artist) {
            this.id = id;
            this.title = title;
            this.artist = artist;
        }
    }

    interface Listener {
        void onStatus(String status);
        void onRoomState(String summary);
        void onCatalog(java.util.List<Song> songs);
    }

    interface SearchCallback { void onResult(java.util.List<Song> songs, String error); }
    interface ImportCallback { void onResult(String message); }

    private final OkHttpClient httpClient = new OkHttpClient();
    private final SharedPreferences preferences;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Listener listener;
    private WebSocket socket;
    private String server = "";
    private String room = "";
    private String name = "Singer";
    private String action = "GUEST_JOIN";
    private long generation;
    private int reconnectAttempt;
    private boolean reconnectEnabled;
    private boolean connected;
    private boolean roomReady;
    private String pendingQueueTitle = "";
    private long playbackRevision = -1;

    RoomClient(Context context, Listener listener) {
        preferences = context.getSharedPreferences("sundayroom_android", Context.MODE_PRIVATE);
        this.listener = listener;
    }

    void joinGuest(String serverText, String roomCode, String guestName) {
        connect(serverText, roomCode, guestName, "GUEST_JOIN");
    }

    void createHost(String serverText, String roomCode) {
        connect(serverText, roomCode, "", "HOST_CREATE_ROOM");
    }

    void resumeSaved(String serverText, String roomCode, String guestName) {
        String savedAction = preferences.getString("action", "");
        if (!"GUEST_JOIN".equals(savedAction) && !"HOST_CREATE_ROOM".equals(savedAction)) {
            listener.onStatus("No saved room role; choose Join Room or Create Host Room first");
            return;
        }
        if (preferences.getString("sessionToken", "").isEmpty()) {
            listener.onStatus("No saved room session; choose Join Room or Create Host Room first");
            return;
        }
        connect(serverText, roomCode, guestName, savedAction);
    }

    void queueSong(String songId, String title, String artist, String singerName, String mode, String partnerName, String dedication) {
        if (socket == null || !connected) {
            listener.onStatus("Join a room before queuing a song");
            return;
        }
        if (!roomReady) {
            listener.onStatus("Room is still connecting; try again in a moment");
            return;
        }
        try {
            JSONObject message = new JSONObject();
            message.put("type", "QUEUE_SONG");
            message.put("songId", songId);
            message.put("title", title);
            message.put("artist", artist);
            message.put("singerName", singerName);
            message.put("mode", "duet".equals(mode) ? "duet" : "single");
            message.put("partnerName", partnerName == null ? "" : partnerName.trim());
            message.put("dedication", dedication == null ? "" : dedication.trim());
            pendingQueueTitle = title;
            if (socket.send(message.toString())) {
                listener.onStatus("Submitting song to the room…");
            } else {
                connected = false;
                roomReady = false;
                pendingQueueTitle = "";
                listener.onStatus("Song could not reach the room; reconnecting now");
            }
        } catch (Exception error) {
            listener.onStatus("Could not queue song: " + error.getMessage());
        }
    }

    void searchYouTube(String query, SearchCallback callback) {
        if (socket == null || !connected || !roomReady) {
            callback.onResult(new java.util.ArrayList<>(), "Join a room before searching YouTube");
            return;
        }
        String cleanQuery = query == null ? "" : query.trim();
        if (cleanQuery.isEmpty()) { callback.onResult(new java.util.ArrayList<>(), "Enter a song or artist first"); return; }
        String token = preferences.getString("sessionToken", "");
        Request request = new Request.Builder().url(server + "/api/downloader/search?q=" + android.net.Uri.encode(cleanQuery))
                .header("X-SundayRoom-Session", token).get().build();
        httpClient.newCall(request).enqueue(new okhttp3.Callback() {
            @Override public void onFailure(okhttp3.Call call, java.io.IOException error) { callback.onResult(new java.util.ArrayList<>(), "YouTube search is unavailable: " + error.getMessage()); }
            @Override public void onResponse(okhttp3.Call call, Response response) {
                java.util.ArrayList<Song> songs = new java.util.ArrayList<>();
                String error = null;
                try {
                    JSONObject body = new JSONObject(response.body().string());
                    if (!response.isSuccessful()) error = body.optString("error", "YouTube search failed");
                    org.json.JSONArray results = body.optJSONArray("results");
                    if (results != null) for (int index = 0; index < results.length(); index++) {
                        JSONObject item = results.optJSONObject(index);
                        if (item != null) songs.add(new Song(item.optString("url", ""), item.optString("title", "Untitled"), item.optString("uploader", "YouTube")));
                    }
                } catch (Exception parseError) { error = "YouTube search returned an invalid response"; }
                finally { response.close(); }
                callback.onResult(songs, error);
            }
        });
    }

    void importYouTube(String url, String singerName, ImportCallback callback) {
        if (socket == null || !connected || !roomReady) {
            callback.onResult("Join a room before importing a song");
            return;
        }
        try {
            JSONObject payload = new JSONObject();
            payload.put("queryOrUrl", url);
            payload.put("mode", "video");
            payload.put("roomCode", room);
            payload.put("singerName", singerName);
            payload.put("autoQueue", true);
            Request request = new Request.Builder().url(server + "/api/downloader/fetch")
                    .header("X-SundayRoom-Session", preferences.getString("sessionToken", ""))
                    .header("Content-Type", "application/json")
                    .post(RequestBody.create(payload.toString(), MediaType.parse("application/json"))).build();
            httpClient.newCall(request).enqueue(new okhttp3.Callback() {
                @Override public void onFailure(okhttp3.Call call, java.io.IOException error) { callback.onResult("Import failed: " + error.getMessage()); }
                @Override public void onResponse(okhttp3.Call call, Response response) {
                    String message;
                    String jobId = "";
                    try {
                        JSONObject body = new JSONObject(response.body().string());
                        message = response.isSuccessful() ? "Download started; checking progress…" : body.optString("error", "Import failed");
                        jobId = body.optString("jobId", "");
                    }
                    catch (Exception error) { message = "Import returned an invalid response"; }
                    finally { response.close(); }
                    callback.onResult(message);
                    if (response.isSuccessful() && !jobId.isEmpty()) pollImport(jobId, callback, 0);
                }
            });
        } catch (Exception error) { callback.onResult("Import failed: " + error.getMessage()); }
    }

    private void pollImport(String jobId, ImportCallback callback, int attempt) {
        if (attempt >= 120) { callback.onResult("Download timed out; check the Host Stage queue."); return; }
        handler.postDelayed(() -> {
            Request request = new Request.Builder().url(server + "/api/downloader/" + android.net.Uri.encode(jobId))
                    .header("X-SundayRoom-Session", preferences.getString("sessionToken", "")).get().build();
            httpClient.newCall(request).enqueue(new okhttp3.Callback() {
                @Override public void onFailure(okhttp3.Call call, java.io.IOException error) { callback.onResult("Download status unavailable; check the Host Stage queue."); }
                @Override public void onResponse(okhttp3.Call call, Response response) {
                    String message = "Download status unavailable";
                    String nextStatus = "";
                    try {
                        JSONObject body = new JSONObject(response.body().string());
                        nextStatus = body.optString("status", "");
                        int progress = body.optInt("progress", 0);
                        if ("ready".equals(nextStatus)) message = "Imported and queued locally: " + body.optString("title", "song");
                        else if ("error".equals(nextStatus) || "cancelled".equals(nextStatus)) message = body.optString("error", "The local import failed.");
                        else message = "Downloading locally: " + progress + "%";
                    } catch (Exception error) { message = "Download status returned an invalid response"; }
                    finally { response.close(); }
                    callback.onResult(message);
                    if (response.isSuccessful() && !"ready".equals(nextStatus) && !"error".equals(nextStatus) && !"cancelled".equals(nextStatus)) {
                        pollImport(jobId, callback, attempt + 1);
                    }
                }
            });
        }, 1200L);
    }

    private void connect(String serverText, String roomCode, String displayName, String requestedAction) {
        server = serverText.trim().replaceAll("/$", "");
        room = roomCode.trim().toUpperCase();
        name = displayName.trim().isEmpty() ? "Singer" : displayName.trim();
        action = requestedAction;
        String savedRoom = preferences.getString("roomCode", "");
        String savedAction = preferences.getString("action", "");
        if (!room.equals(savedRoom) || !requestedAction.equals(savedAction)) {
            preferences.edit().remove("sessionToken").apply();
            playbackRevision = -1;
        }
        preferences.edit().putString("roomCode", room).putString("action", requestedAction).apply();
        reconnectEnabled = true;
        connected = false;
        roomReady = false;
        reconnectAttempt = 0;
        generation++;
        handler.removeCallbacksAndMessages(null);
        if (socket != null) socket.cancel();
        socket = null;
        open(generation);
    }

    void disconnect() {
        reconnectEnabled = false;
        connected = false;
        roomReady = false;
        generation++;
        handler.removeCallbacksAndMessages(null);
        if (socket != null) socket.cancel();
        socket = null;
        listener.onStatus("Disconnected");
    }

    private void open(long expectedGeneration) {
        try {
            java.net.URI base = java.net.URI.create(server);
            String scheme = "https".equalsIgnoreCase(base.getScheme()) ? "wss" : "ws";
            String port = base.getPort() >= 0 ? ":" + base.getPort() : "";
            String socketUrl = scheme + "://" + base.getHost() + port;
            Request request = new Request.Builder().url(socketUrl).build();
            socket = httpClient.newWebSocket(request, new ListenerImpl(expectedGeneration));
            listener.onStatus("Connecting…");
        } catch (Exception error) {
            listener.onStatus("Connection error: " + error.getMessage());
            scheduleReconnect(expectedGeneration);
        }
    }

    private void scheduleReconnect(long expectedGeneration) {
        if (!reconnectEnabled || expectedGeneration != generation) return;
        long delay = Math.min(30000L, 1000L * (1L << Math.min(reconnectAttempt, 5)));
        reconnectAttempt++;
        listener.onStatus("Reconnecting in " + (delay / 1000) + "s");
        handler.postDelayed(() -> open(expectedGeneration), delay);
    }

    private final class ListenerImpl extends WebSocketListener {
        private final long expectedGeneration;

        ListenerImpl(long expectedGeneration) { this.expectedGeneration = expectedGeneration; }

        @Override public void onOpen(WebSocket webSocket, Response response) {
            connected = true;
            try {
                JSONObject join = new JSONObject();
                join.put("type", action);
                join.put("code", room);
                if ("GUEST_JOIN".equals(action)) join.put("name", name);
                String token = preferences.getString("sessionToken", "");
                if (!token.isEmpty()) join.put("sessionToken", token);
                webSocket.send(join.toString());
                reconnectAttempt = 0;
            } catch (Exception error) {
                listener.onStatus("Join error: " + error.getMessage());
            }
        }

        @Override public void onMessage(WebSocket webSocket, String text) {
            try {
                JSONObject message = new JSONObject(text);
                String type = message.optString("type");
                if ("SESSION".equals(type)) {
                    String token = message.optString("token", "");
                    if (!token.isEmpty()) preferences.edit().putString("sessionToken", token).apply();
                    listener.onStatus("Connected as " + message.optString("role", "room member"));
                } else if ("ROOM_STATE".equals(type)) {
                    roomReady = true;
                    JSONObject roomState = message.optJSONObject("room");
                    String code = roomState == null ? room : roomState.optString("code", room);
                    JSONObject nowPlaying = roomState == null ? null : roomState.optJSONObject("nowPlaying");
                    String title = nowPlaying == null ? "Waiting for a song" : nowPlaying.optString("title", "Untitled");
                    String artist = nowPlaying == null ? "" : nowPlaying.optString("artist", "");
                    int guestCount = roomState == null ? 0 : roomState.optJSONObject("guests") == null ? 0 : roomState.optJSONObject("guests").length();
                    int queueCount = roomState == null || roomState.optJSONArray("queue") == null ? 0 : roomState.optJSONArray("queue").length();
                    String track = artist.isEmpty() ? title : title + " — " + artist;
                    String summary = "Room " + code + " · " + track + " · " + queueCount + " queued · " + guestCount + " guest(s)";
                    if (!pendingQueueTitle.isEmpty()) {
                        boolean confirmed = title.equals(pendingQueueTitle);
                        org.json.JSONArray queue = roomState == null ? null : roomState.optJSONArray("queue");
                        for (int index = 0; !confirmed && queue != null && index < queue.length(); index++) {
                            JSONObject queueItem = queue.optJSONObject(index);
                            confirmed = queueItem != null && pendingQueueTitle.equals(queueItem.optString("title", ""));
                        }
                        if (confirmed) {
                            summary = "Queued " + pendingQueueTitle + " · " + summary;
                            pendingQueueTitle = "";
                        }
                    }
                    listener.onRoomState(summary);
                    org.json.JSONArray catalog = message.optJSONArray("catalog");
                    if (catalog != null) {
                        java.util.ArrayList<Song> songs = new java.util.ArrayList<>();
                        for (int index = 0; index < catalog.length(); index++) {
                            JSONObject item = catalog.optJSONObject(index);
                            if (item == null) continue;
                            String id = item.optString("id", "");
                            String songTitle = item.optString("title", "Untitled");
                            if (!id.isEmpty()) songs.add(new Song(id, songTitle, item.optString("artist", "")));
                        }
                        listener.onCatalog(songs);
                    }
                } else if ("PLAYBACK_STATE".equals(type)) {
                    JSONObject playback = message.optJSONObject("playback");
                    if (playback == null) return;
                    long revision = playback.optLong("revision", -1);
                    if (revision < playbackRevision) return;
                    playbackRevision = revision;
                    String state = playback.optBoolean("isPlaying", false) ? "Playing" : "Paused";
                    double position = playback.optDouble("positionSec", 0);
                    listener.onStatus(state + " · " + String.format(java.util.Locale.US, "%.1fs", position));
                } else if ("ERROR".equals(type)) {
                    String errorMessage = message.optString("message", "Room rejected the connection");
                    roomReady = false;
                    listener.onStatus(errorMessage);
                    String normalizedError = errorMessage.toLowerCase(java.util.Locale.US);
                    if (normalizedError.contains("room")
                            && (normalizedError.contains("not found") || normalizedError.contains("invalid"))) {
                        connected = false;
                        roomReady = false;
                        reconnectEnabled = false;
                        pendingQueueTitle = "";
                        handler.removeCallbacksAndMessages(null);
                        webSocket.close(1000, "room requires setup");
                    } else if (normalizedError.contains("session") || normalizedError.contains("token")) {
                        preferences.edit().remove("sessionToken").apply();
                        webSocket.close(1000, "refresh room session");
                    }
                }
            } catch (Exception error) {
                listener.onStatus("Invalid room message");
            }
        }

        @Override public void onFailure(WebSocket webSocket, Throwable error, Response response) {
            if (expectedGeneration != generation) return;
            connected = false;
            listener.onStatus("Disconnected: " + (error.getMessage() == null ? "network error" : error.getMessage()));
            scheduleReconnect(expectedGeneration);
        }

        @Override public void onClosed(WebSocket webSocket, int code, String reason) {
            if (expectedGeneration != generation) return;
            connected = false;
            scheduleReconnect(expectedGeneration);
        }
    }
}
