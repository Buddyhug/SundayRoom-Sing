package com.buddyhug.sundayroomsing.tv;

import android.app.Activity;
import android.media.MediaPlayer;
import android.graphics.Color;
import android.graphics.Typeface;
import android.os.Bundle;
import android.os.Handler;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.net.Uri;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;

import java.util.concurrent.TimeUnit;

import java.util.Locale;

public final class MainActivity extends Activity implements RoomStageClient.Listener {
    private final Handler handler = new Handler();
    private RoomStageClient client;
    private EditText serverInput;
    private EditText roomInput;
    private TextView status;
    private TextView stageTitle;
    private TextView stageArtist;
    private TextView stageMedia;
    private TextView stageSinger;
    private TextView stageLyric;
    private TextView stageNextLyric;
    private TextView stageClock;
    private RoomStageClient.Snapshot snapshot;
    private String connectionStatus = "Ready";
    private MediaPlayer mediaPlayer;
    private boolean playerPrepared;
    private boolean stageActive;
    private boolean acceptanceMode;
    private boolean launchStartStage;
    private String loadedMediaId = "";
    private String mediaStatus = "Waiting for authorized local media";
    private final OkHttpClient healthClient = new OkHttpClient.Builder()
            .connectTimeout(5, TimeUnit.SECONDS)
            .readTimeout(5, TimeUnit.SECONDS)
            .callTimeout(8, TimeUnit.SECONDS)
            .build();

    @Override
    public void onCreate(Bundle state) {
        super.onCreate(state);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN, WindowManager.LayoutParams.FLAG_FULLSCREEN);
        client = new RoomStageClient(this, this);
        acceptanceMode = getIntent().getBooleanExtra("acceptanceMode", false);
        launchStartStage = getIntent().getBooleanExtra("startStage", false);
        showSetup();
    }

    @Override
    protected void onDestroy() {
        if (client != null) client.disconnect();
        healthClient.dispatcher().cancelAll();
        releasePlayer();
        handler.removeCallbacksAndMessages(null);
        super.onDestroy();
    }

    @Override
    protected void onStop() {
        super.onStop();
        handler.removeCallbacks(clockTick);
        if (stageActive) {
            client.disconnect();
            releasePlayer();
        }
    }

    @Override
    protected void onStart() {
        super.onStart();
        if (stageActive) {
            client.connect(client.savedServer(), client.savedRoom());
            if (!acceptanceMode) handler.post(clockTick);
        }
    }

    private void showSetup() {
        LinearLayout root = baseLayout();
        TextView title = text("SUNDAYROOM SING", 34, Color.WHITE);
        TextView subtitle = text("Android TV read-only stage", 22, Color.rgb(102, 217, 255));
        TextView help = text("Connect this TV to the Host Stage on the same private LAN. The TV displays room state and lyrics but never controls playback.", 18, Color.LTGRAY);
        help.setMaxWidth(900);
        String launchServer = getIntent().getStringExtra("hostUrl");
        String launchRoom = getIntent().getStringExtra("roomCode");
        serverInput = input("Host URL", launchServer == null ? client.savedServer() : launchServer);
        roomInput = input("Room code", launchRoom == null ? client.savedRoom() : launchRoom);
        Button connect = new Button(this);
        connect.setText("START STAGE");
        connect.setFocusable(true);
        connect.setFocusableInTouchMode(true);
        connect.setOnClickListener(view -> showStage());
        Button test = new Button(this);
        test.setText("TEST CONNECTION");
        test.setOnClickListener(view -> testConnection());
        Button clear = new Button(this);
        clear.setText("CLEAR FIELDS");
        clear.setOnClickListener(view -> {
            serverInput.setText("");
            roomInput.setText("");
            serverInput.requestFocus();
        });
        status = text("Ready", 16, Color.LTGRAY);
        root.addView(title);
        root.addView(subtitle);
        root.addView(help);
        root.addView(text("HOST URL", 14, Color.rgb(160, 170, 190)));
        root.addView(serverInput);
        root.addView(text("ROOM CODE", 14, Color.rgb(160, 170, 190)));
        root.addView(roomInput);
        root.addView(test);
        root.addView(connect);
        root.addView(clear);
        root.addView(status);
        boolean shouldStart = launchStartStage
                && !serverInput.getText().toString().trim().isEmpty()
                && !roomInput.getText().toString().trim().isEmpty();
        launchStartStage = false;
        setContentView(root);
        root.post(() -> {
            if (shouldStart) showStage();
            else connect.requestFocus();
        });
    }

    private void testConnection() {
        String server = serverInput.getText().toString().trim().replaceAll("/$", "");
        if (server.isEmpty()) {
            status.setText("Enter a host URL first");
            return;
        }
        status.setText("Testing host connection…");
        Request request;
        try {
            request = new Request.Builder().url(server + "/api/health").get().build();
        } catch (IllegalArgumentException error) {
            status.setText("Use a complete URL, such as http://192.168.1.234:3100");
            return;
        }
        healthClient.newCall(request).enqueue(new Callback() {
            @Override public void onFailure(Call call, java.io.IOException error) {
                runOnUiThread(() -> status.setText("Host unreachable: check URL, firewall, and LAN"));
            }
            @Override public void onResponse(Call call, Response response) {
                String message = "Host replied HTTP " + response.code();
                if (response.isSuccessful()) {
                    try {
                        String body = response.body() == null ? "" : response.body().string();
                        org.json.JSONObject health = new org.json.JSONObject(body);
                        String requestedRoom = roomInput.getText().toString().trim();
                        boolean roomFound = false;
                        org.json.JSONArray roomCodes = health.optJSONArray("roomCodes");
                        if (roomCodes != null) {
                            for (int index = 0; index < roomCodes.length(); index++) {
                                if (requestedRoom.equalsIgnoreCase(roomCodes.optString(index))) {
                                    roomFound = true;
                                    break;
                                }
                            }
                        }
                        message = "Host reachable · " + health.optInt("activeRooms", 0) + " active room(s)"
                                + (requestedRoom.isEmpty() ? "" : (roomFound ? " · room found" : " · room not found"));
                    } catch (Exception ignored) {
                        message = "Host reachable · health response received";
                    }
                }
                response.close();
                final String healthMessage = message;
                Request capabilitiesRequest;
                try {
                    capabilitiesRequest = new Request.Builder().url(server + "/api/capabilities").get().build();
                } catch (IllegalArgumentException error) {
                    runOnUiThread(() -> status.setText(healthMessage + " · invalid capabilities URL"));
                    return;
                }
                healthClient.newCall(capabilitiesRequest).enqueue(new Callback() {
                    @Override public void onFailure(Call capabilitiesCall, java.io.IOException capabilitiesError) {
                        runOnUiThread(() -> status.setText(healthMessage + " · capabilities unavailable"));
                    }
                    @Override public void onResponse(Call capabilitiesCall, Response capabilitiesResponse) {
                        boolean ready = false;
                        try {
                            String capabilitiesBody = capabilitiesResponse.body() == null ? "" : capabilitiesResponse.body().string();
                            org.json.JSONObject body = new org.json.JSONObject(capabilitiesBody);
                            org.json.JSONObject capabilities = body.optJSONObject("capabilities");
                            ready = capabilities != null && capabilities.optBoolean("roomSessions", false)
                                    && capabilities.optBoolean("cdgPlayback", false);
                        } catch (Exception ignored) {
                            ready = false;
                        }
                        capabilitiesResponse.close();
                        final boolean finalReady = ready;
                        runOnUiThread(() -> status.setText(finalReady
                                ? healthMessage + " · room sessions and CD+G enabled"
                                : healthMessage + " · required capabilities unavailable"));
                    }
                });
            }
        });
    }

    private void showStage() {
        String server = serverInput.getText().toString().trim();
        if (!isValidHostUrl(server)) {
            status.setText("Enter the host URL, including http:// or https://");
            serverInput.requestFocus();
            return;
        }
        String roomCode = roomInput.getText().toString().trim().toUpperCase(java.util.Locale.US);
        if (roomCode.isEmpty()) {
            status.setText("Enter a room code before starting the stage");
            roomInput.requestFocus();
            return;
        }
        roomInput.setText(roomCode);
        stageActive = true;
        LinearLayout root = baseLayout();
        stageTitle = text("Stage ready", 48, Color.WHITE);
        stageTitle.setContentDescription("Current song title");
        stageArtist = text("Choose a song from the Host Stage.", 24, Color.LTGRAY);
        stageArtist.setContentDescription("Current song artist");
        mediaStatus = "Waiting for authorized local media";
        stageMedia = text(mediaStatus, 15, Color.rgb(160, 170, 190));
        stageMedia.setContentDescription("Media playback availability");
        stageSinger = text("Waiting for the next singer", 18, Color.rgb(102, 217, 255));
        stageSinger.setContentDescription("Current singer");
        stageLyric = text("Waiting for the room to start.", 36, Color.WHITE);
        stageLyric.setContentDescription("Current lyric");
        stageNextLyric = text("Next lyric will appear here", 20, Color.LTGRAY);
        stageNextLyric.setContentDescription("Next lyric");
        stageClock = text("Connecting…", 16, Color.LTGRAY);
        root.addView(text("SUNDAYROOM SING", 18, Color.rgb(102, 217, 255)));
        root.addView(stageTitle);
        root.addView(stageArtist);
        root.addView(stageMedia);
        root.addView(stageSinger);
        root.addView(stageLyric);
        root.addView(stageNextLyric);
        root.addView(stageClock);
        setContentView(root);
        client.connect(server, roomCode);
        if (!acceptanceMode) handler.post(clockTick);
    }

    private boolean isValidHostUrl(String value) {
        if (value.isEmpty()) return false;
        Uri parsed = Uri.parse(value);
        String scheme = parsed.getScheme();
        return ("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme))
                && parsed.getHost() != null;
    }

    @Override
    public void onBackPressed() {
        if (stageTitle != null) {
            stageActive = false;
            client.disconnect();
            handler.removeCallbacks(clockTick);
            stageTitle = null;
            showSetup();
            return;
        }
        super.onBackPressed();
    }

    private void syncMediaPlayer() {
        if (snapshot == null || !snapshot.isLocalMedia || snapshot.mediaId.isEmpty()) {
            mediaStatus = "Metadata only · Host Stage playback remains authoritative";
            releasePlayer();
            return;
        }
        if (!snapshot.mediaId.equals(loadedMediaId)) {
            releasePlayer();
            loadedMediaId = snapshot.mediaId;
            mediaStatus = "LOCAL MEDIA · loading";
            mediaPlayer = new MediaPlayer();
            mediaPlayer.setOnPreparedListener(player -> {
                playerPrepared = true;
                mediaStatus = "LOCAL MEDIA · TV playback enabled";
                updateStage();
                syncMediaPlayerClock();
            });
            mediaPlayer.setOnErrorListener((player, what, extra) -> {
                String failedMediaId = snapshot.mediaId;
                mediaStatus = "MEDIA UNAVAILABLE · Host Stage continues";
                onStatus("Android TV media error · check the authorized track");
                releasePlayer();
                loadedMediaId = failedMediaId;
                updateStage();
                return true;
            });
            try {
                String base = client.savedServer().replaceAll("/$", "");
                mediaPlayer.setDataSource(this, Uri.parse(base + "/media/" + Uri.encode(snapshot.mediaId)));
                mediaPlayer.prepareAsync();
            } catch (Exception error) {
                String failedMediaId = snapshot.mediaId;
                mediaStatus = "MEDIA UNAVAILABLE · Host Stage continues";
                onStatus("Could not load local media · check the authorized track");
                releasePlayer();
                loadedMediaId = failedMediaId;
            }
            return;
        }
        syncMediaPlayerClock();
    }

    private void syncMediaPlayerClock() {
        if (mediaPlayer == null || !playerPrepared) return;
        double position = snapshot.positionSec;
        if (snapshot.isPlaying && snapshot.updatedAt > 0) position += Math.max(0, System.currentTimeMillis() - snapshot.updatedAt) / 1000.0;
        int target = (int) Math.max(0, position * 1000);
        if (Math.abs(mediaPlayer.getCurrentPosition() - target) > 1200) mediaPlayer.seekTo(target);
        if (snapshot.isPlaying && !mediaPlayer.isPlaying()) mediaPlayer.start();
        if (!snapshot.isPlaying && mediaPlayer.isPlaying()) mediaPlayer.pause();
    }

    private void releasePlayer() {
        loadedMediaId = "";
        playerPrepared = false;
        if (mediaPlayer != null) {
            mediaPlayer.release();
            mediaPlayer = null;
        }
    }

    private final Runnable clockTick = new Runnable() {
        @Override
        public void run() {
            updateStage();
            handler.postDelayed(this, 1000);
        }
    };

    private LinearLayout baseLayout() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER_VERTICAL);
        root.setPadding(72, 48, 72, 48);
        root.setBackgroundColor(Color.rgb(9, 11, 18));
        return root;
    }

    private EditText input(String hint, String value) {
        EditText field = new EditText(this);
        field.setHint(hint);
        field.setText(value);
        field.setTextColor(Color.WHITE);
        field.setHintTextColor(Color.GRAY);
        field.setSingleLine(true);
        field.setSelectAllOnFocus(true);
        field.setOnFocusChangeListener((view, hasFocus) -> {
            if (hasFocus) ((EditText) view).selectAll();
        });
        field.selectAll();
        field.setTextSize(18);
        return field;
    }

    private TextView text(String value, int size, int color) {
        TextView view = new TextView(this);
        view.setText(value);
        view.setTextColor(color);
        view.setTextSize(size);
        view.setTypeface(Typeface.create("sans", Typeface.NORMAL));
        view.setPadding(0, 12, 0, 12);
        return view;
    }

    private void updateStage() {
        if (stageTitle == null) return;
        if (snapshot == null) {
            stageClock.setText(connectionStatus);
            return;
        }
        stageTitle.setText(snapshot.title);
        stageArtist.setText(snapshot.artist);
        stageMedia.setText(snapshot.isLocalMedia ? mediaStatus : "METADATA ONLY · Host Stage playback remains authoritative");
        double position = snapshot.positionSec;
        if (snapshot.isPlaying && snapshot.updatedAt > 0) position += Math.max(0, System.currentTimeMillis() - snapshot.updatedAt) / 1000.0;
        String lyric = "Take the stage.";
        for (RoomStageClient.LyricLine line : snapshot.lines) {
            if (line.time <= position) lyric = line.text;
        }
        String nextLyric = "Next lyric will appear here";
        for (RoomStageClient.LyricLine line : snapshot.lines) {
            if (line.time > position + 0.25) {
                nextLyric = "Next: " + line.text;
                break;
            }
        }
        stageSinger.setText(snapshot.singerName.isEmpty() ? "Waiting for the next singer" : "Now singing: " + snapshot.singerName);
        stageLyric.setText(lyric);
        stageNextLyric.setText(nextLyric);
        stageClock.setText(String.format(Locale.US, "Room %s · %s · %.1fs · %s", snapshot.roomCode, snapshot.isPlaying ? "Playback live" : "Paused", position, connectionStatus));
        stageClock.setContentDescription("Playback and connection state: " + stageClock.getText());
        syncMediaPlayerClock();
    }

    @Override
    public void onSnapshot(RoomStageClient.Snapshot next) {
        runOnUiThread(() -> {
            snapshot = next;
            syncMediaPlayer();
            updateStage();
        });
    }

    @Override
    public void onStatus(String message) {
        runOnUiThread(() -> {
            connectionStatus = message;
            if (status != null) status.setText(message);
            if (stageClock != null) updateStage();
        });
    }
}
