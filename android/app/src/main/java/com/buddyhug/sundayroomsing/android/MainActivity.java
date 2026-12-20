package com.buddyhug.sundayroomsing.android;

import android.app.Activity;
import android.Manifest;
import android.content.pm.PackageManager;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.content.ClipboardManager;
import android.content.ClipData;
import android.content.Context;
import android.os.Bundle;
import android.graphics.Color;
import android.net.Uri;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

import okhttp3.OkHttpClient;
import okhttp3.Request;

public final class MainActivity extends Activity {
    private final OkHttpClient httpClient = new OkHttpClient();
    private RoomClient roomClient;
    private TextView status;
    private LinearLayout songResults;
    private EditText songSearch;
    private EditText youtubeSearch;
    private LinearLayout youtubeResults;
    private List<RoomClient.Song> catalog = new ArrayList<>();
    private AudioRecord audioRecord;
    private Thread micThread;
    private volatile boolean micRunning;
    private Button micPermission;
    private CheckBox duetMode;
    private EditText duetPartner;
    private EditText queueDedication;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(32, 48, 32, 32);
        root.setBackgroundColor(Color.rgb(5, 8, 22));

        TextView title = new TextView(this);
        title.setText("SUNDAYROOM SING\nAndroid host and guest");
        title.setTextColor(Color.WHITE);
        title.setTextSize(28);
        root.addView(title, fieldParams());

        status = new TextView(this);
        status.setTextColor(Color.LTGRAY);
        status.setText("Ready");
        status.setContentDescription("SundayRoom connection status");
        root.addView(status, fieldParams());

        EditText hostUrl = new EditText(this);
        hostUrl.setHint("Host URL, e.g. http://192.168.1.234:3100");
        hostUrl.setSingleLine(true);
        hostUrl.setSelectAllOnFocus(true);
        hostUrl.setContentDescription("SundayRoom host URL");
        hostUrl.setText(getIntent().getStringExtra("hostUrl") != null
                ? getIntent().getStringExtra("hostUrl")
                : getPreferences(MODE_PRIVATE).getString("hostUrl", ""));
        root.addView(hostUrl, fieldParams());

        EditText roomCode = new EditText(this);
        roomCode.setHint("Room code");
        roomCode.setSingleLine(true);
        roomCode.setSelectAllOnFocus(true);
        roomCode.setContentDescription("SundayRoom room code");
        roomCode.setText(getIntent().getStringExtra("roomCode") != null
                ? getIntent().getStringExtra("roomCode")
                : getPreferences(MODE_PRIVATE).getString("roomCode", "KVCV"));
        root.addView(roomCode, fieldParams());

        EditText singerName = new EditText(this);
        singerName.setHint("Singer name");
        singerName.setSingleLine(true);
        singerName.setSelectAllOnFocus(true);
        singerName.setContentDescription("Singer name");
        singerName.setText(getIntent().getStringExtra("singerName") != null
                ? getIntent().getStringExtra("singerName")
                : getPreferences(MODE_PRIVATE).getString("singerName", "Singer"));
        root.addView(singerName, fieldParams());

        duetMode = new CheckBox(this);
        duetMode.setText("REQUEST AS DUET");
        duetMode.setTextColor(Color.WHITE);
        duetMode.setContentDescription("Request the song as a duet");
        root.addView(duetMode, fieldParams());

        duetPartner = new EditText(this);
        duetPartner.setHint("Duet partner (optional)");
        duetPartner.setSingleLine(true);
        duetPartner.setContentDescription("Duet partner name");
        duetPartner.setVisibility(android.view.View.GONE);
        root.addView(duetPartner, fieldParams());
        duetMode.setOnCheckedChangeListener((button, checked) -> duetPartner.setVisibility(checked ? android.view.View.VISIBLE : android.view.View.GONE));

        queueDedication = new EditText(this);
        queueDedication.setHint("Dedication for the stage (optional)");
        queueDedication.setSingleLine(true);
        queueDedication.setContentDescription("Optional song dedication");
        root.addView(queueDedication, fieldParams());

        micPermission = new Button(this);
        micPermission.setText("ENABLE LOCAL MIC FEEDBACK");
        micPermission.setContentDescription("Enable optional local microphone feedback");
        micPermission.setOnClickListener(view -> {
            if (micRunning) stopMicMeter();
            else requestMicPermission();
        });
        root.addView(micPermission, fieldParams());

        Button check = new Button(this);
        check.setText("TEST CONNECTION");
        check.setContentDescription("Test SundayRoom connection");
        check.setOnClickListener(view -> {
            if (!validateConnectionFields(hostUrl, roomCode)) return;
            saveFields(hostUrl, roomCode, singerName);
            checkHealth(hostUrl.getText().toString().trim());
        });
        root.addView(check, fieldParams());

        Button join = new Button(this);
        join.setText("JOIN ROOM");
        join.setContentDescription("Join SundayRoom as a guest");
        join.setOnClickListener(view -> {
            if (!validateConnectionFields(hostUrl, roomCode)) return;
            saveFields(hostUrl, roomCode, singerName);
            ensureRoomClient().joinGuest(hostUrl.getText().toString(), roomCode.getText().toString(), singerName.getText().toString());
        });
        root.addView(join, fieldParams());

        Button create = new Button(this);
        create.setText("CREATE HOST ROOM");
        create.setContentDescription("Create a SundayRoom host room");
        create.setOnClickListener(view -> {
            if (!validateConnectionFields(hostUrl, roomCode)) return;
            saveFields(hostUrl, roomCode, singerName);
            ensureRoomClient().createHost(hostUrl.getText().toString(), roomCode.getText().toString());
        });
        root.addView(create, fieldParams());

        Button reconnect = new Button(this);
        reconnect.setText("RECONNECT SAVED ROOM");
        reconnect.setContentDescription("Reconnect to the saved SundayRoom session");
        reconnect.setOnClickListener(view -> {
            if (!validateConnectionFields(hostUrl, roomCode)) return;
            saveFields(hostUrl, roomCode, singerName);
            ensureRoomClient().resumeSaved(hostUrl.getText().toString(), roomCode.getText().toString(), singerName.getText().toString());
        });
        root.addView(reconnect, fieldParams());

        Button copyRoomCode = new Button(this);
        copyRoomCode.setText("COPY ROOM CODE");
        copyRoomCode.setContentDescription("Copy the room code");
        copyRoomCode.setOnClickListener(view -> {
            String code = roomCode.getText().toString().trim().toUpperCase();
            if (code.isEmpty()) {
                status.setText("Enter a room code first");
                roomCode.requestFocus();
                return;
            }
            ClipboardManager clipboard = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
            clipboard.setPrimaryClip(ClipData.newPlainText("SundayRoom code", code));
            status.setText("Copied room code " + code);
        });
        root.addView(copyRoomCode, fieldParams());

        Button copyInvite = new Button(this);
        copyInvite.setText("COPY GUEST INVITE");
        copyInvite.setContentDescription("Copy the guest room invite");
        copyInvite.setOnClickListener(view -> {
            String baseUrl = hostUrl.getText().toString().trim().replaceAll("/$", "");
            String code = roomCode.getText().toString().trim().toUpperCase();
            if (!validateConnectionFields(hostUrl, roomCode)) return;
            String invite = baseUrl + "/sing.html?mode=guest&room=" + Uri.encode(code);
            ClipboardManager clipboard = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
            clipboard.setPrimaryClip(ClipData.newPlainText("SundayRoom guest invite", invite));
            status.setText("Copied guest invite for " + code);
        });
        root.addView(copyInvite, fieldParams());

        Button queueDemo = new Button(this);
        queueDemo.setText("QUEUE DEMO SONG");
        queueDemo.setContentDescription("Queue the demo song");
        queueDemo.setOnClickListener(view -> {
            if (roomClient == null) {
                status.setText("Join a room before queuing a song");
                return;
            }
            queueSong("bohemian-rhapsody", "Bohemian Rhapsody", "Queen", singerName.getText().toString());
        });
        root.addView(queueDemo, fieldParams());

        TextView libraryHeading = new TextView(this);
        libraryHeading.setText("SONG LIBRARY");
        libraryHeading.setTextColor(Color.WHITE);
        libraryHeading.setTextSize(20);
        root.addView(libraryHeading, fieldParams());

        songSearch = new EditText(this);
        songSearch.setHint("Search title or artist");
        songSearch.setSingleLine(true);
        songSearch.setContentDescription("Search SundayRoom song library");
        songSearch.setOnEditorActionListener((view, actionId, event) -> {
            updateSongResults(catalog);
            return false;
        });
        root.addView(songSearch, fieldParams());

        Button searchSongs = new Button(this);
        searchSongs.setText("SEARCH SONGS");
        searchSongs.setContentDescription("Search the SundayRoom song library");
        searchSongs.setOnClickListener(view -> updateSongResults(catalog));
        root.addView(searchSongs, fieldParams());

        songResults = new LinearLayout(this);
        songResults.setOrientation(LinearLayout.VERTICAL);
        root.addView(songResults, fieldParams());

        TextView youtubeHeading = new TextView(this);
        youtubeHeading.setText("AUTHORIZED YOUTUBE IMPORT");
        youtubeHeading.setTextColor(Color.WHITE);
        youtubeHeading.setTextSize(20);
        root.addView(youtubeHeading, fieldParams());
        youtubeSearch = new EditText(this);
        youtubeSearch.setHint("Search YouTube on the host PC");
        youtubeSearch.setSingleLine(true);
        youtubeSearch.setContentDescription("Search authorized YouTube imports");
        root.addView(youtubeSearch, fieldParams());
        Button youtubeButton = new Button(this);
        youtubeButton.setText("SEARCH YOUTUBE");
        youtubeButton.setContentDescription("Search YouTube for an authorized local import");
        youtubeButton.setOnClickListener(view -> searchYouTube());
        root.addView(youtubeButton, fieldParams());
        TextView youtubeNote = new TextView(this);
        youtubeNote.setText("Downloads are handled by the host and played locally; no embedded feed or ad-blocker is provided.");
        youtubeNote.setTextColor(Color.LTGRAY);
        root.addView(youtubeNote, fieldParams());
        youtubeResults = new LinearLayout(this);
        youtubeResults.setOrientation(LinearLayout.VERTICAL);
        root.addView(youtubeResults, fieldParams());

        Button disconnect = new Button(this);
        disconnect.setText("DISCONNECT");
        disconnect.setContentDescription("Disconnect from SundayRoom");
        disconnect.setOnClickListener(view -> {
            if (roomClient != null) roomClient.disconnect();
            else status.setText("Already disconnected");
        });
        root.addView(disconnect, fieldParams());

        String launchAction = getIntent().getStringExtra("action");
        if ("join".equalsIgnoreCase(launchAction)) join.performClick();
        if ("host".equalsIgnoreCase(launchAction)) create.performClick();

        ScrollView scrollView = new ScrollView(this);
        scrollView.addView(root);
        setContentView(scrollView);
    }

    @Override
    protected void onDestroy() {
        stopMicMeter();
        if (roomClient != null) roomClient.disconnect();
        httpClient.dispatcher().executorService().shutdown();
        super.onDestroy();
    }

    private RoomClient ensureRoomClient() {
        if (roomClient == null) roomClient = new RoomClient(this, new RoomClient.Listener() {
            @Override public void onStatus(String statusText) { runOnUiThread(() -> status.setText(statusText)); }
            @Override public void onRoomState(String summary) { runOnUiThread(() -> status.setText(summary)); }
            @Override public void onCatalog(List<RoomClient.Song> songs) { runOnUiThread(() -> updateSongResults(songs)); }
        });
        return roomClient;
    }

    private void requestMicPermission() {
        if (android.os.Build.VERSION.SDK_INT < 23 || checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            startMicMeter();
            return;
        }
        requestPermissions(new String[] { Manifest.permission.RECORD_AUDIO }, 4101);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != 4101) return;
        boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
        if (granted) startMicMeter();
        else status.setText("Microphone permission denied; local mic feedback remains off.");
    }

    private void startMicMeter() {
        if (micRunning) return;
        int sampleRate = 16000;
        int minBuffer = AudioRecord.getMinBufferSize(sampleRate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
        if (minBuffer <= 0) {
            status.setText("This device does not provide a local microphone meter.");
            return;
        }
        try {
            audioRecord = new AudioRecord(MediaRecorder.AudioSource.MIC, sampleRate,
                    AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, minBuffer * 2);
            audioRecord.startRecording();
            micRunning = true;
            if (micPermission != null) micPermission.setText("STOP LOCAL MIC FEEDBACK");
            status.setText("Local mic feedback active · raw audio stays on this device.");
            micThread = new Thread(() -> {
                short[] samples = new short[Math.max(256, minBuffer / 2)];
                while (micRunning && audioRecord != null) {
                    int count = audioRecord.read(samples, 0, samples.length);
                    if (count <= 0) continue;
                    double sum = 0;
                    for (int index = 0; index < count; index++) {
                        double normalized = samples[index] / 32768.0;
                        sum += normalized * normalized;
                    }
                    final int level = (int) Math.min(100, Math.round(Math.sqrt(sum / count) * 140));
                    runOnUiThread(() -> status.setText("Local mic level " + level + "% · raw audio stays on this device."));
                }
            }, "sundayroom-local-mic");
            micThread.start();
        } catch (RuntimeException error) {
            stopMicMeter();
            status.setText("Microphone could not start: " + error.getMessage());
        }
    }

    private void stopMicMeter() {
        micRunning = false;
        if (audioRecord != null) {
            try { audioRecord.stop(); } catch (IllegalStateException ignored) { }
            audioRecord.release();
            audioRecord = null;
        }
        if (micThread != null) {
            try { micThread.join(500); } catch (InterruptedException interrupted) { Thread.currentThread().interrupt(); }
            micThread = null;
        }
        if (micPermission != null) micPermission.setText("ENABLE LOCAL MIC FEEDBACK");
        if (!isFinishing()) status.setText("Local mic feedback is off; raw audio is not stored or sent.");
    }

    private void checkHealth(String baseUrl) {
        status.setText("Checking host…");
        Request request = new Request.Builder().url(baseUrl.replaceAll("/$", "") + "/api/health").build();
        httpClient.newCall(request).enqueue(new okhttp3.Callback() {
            @Override public void onFailure(okhttp3.Call call, java.io.IOException error) {
                runOnUiThread(() -> status.setText("Unreachable: " + error.getMessage()));
            }

            @Override public void onResponse(okhttp3.Call call, okhttp3.Response response) {
                if (!response.isSuccessful()) {
                    runOnUiThread(() -> status.setText("HTTP " + response.code()));
                    response.close();
                    return;
                }
                response.close();
                Request capabilitiesRequest = new Request.Builder()
                        .url(baseUrl.replaceAll("/$", "") + "/api/capabilities")
                        .build();
                httpClient.newCall(capabilitiesRequest).enqueue(new okhttp3.Callback() {
                    @Override public void onFailure(okhttp3.Call capabilitiesCall, java.io.IOException capabilitiesError) {
                        runOnUiThread(() -> status.setText("Health OK · capabilities unavailable"));
                    }

                    @Override public void onResponse(okhttp3.Call capabilitiesCall, okhttp3.Response capabilitiesResponse) {
                        boolean ready = false;
                        try {
                            org.json.JSONObject body = new org.json.JSONObject(capabilitiesResponse.body().string());
                            org.json.JSONObject capabilities = body.optJSONObject("capabilities");
                            ready = capabilities != null && capabilities.optBoolean("roomSessions", false)
                                    && capabilities.optBoolean("cdgPlayback", false);
                        } catch (Exception ignored) {
                            ready = false;
                        } finally {
                            capabilitiesResponse.close();
                        }
                        boolean finalReady = ready;
                        runOnUiThread(() -> status.setText(finalReady ? "Host ready · room sessions and CD+G enabled" : "Health OK · required capabilities unavailable"));
                    }
                });
            }
        });
    }

    private boolean validateConnectionFields(EditText hostUrl, EditText roomCode) {
        String baseUrl = hostUrl.getText().toString().trim();
        String code = roomCode.getText().toString().trim();
        if (baseUrl.isEmpty()) {
            status.setText("Enter the SundayRoom host URL first");
            hostUrl.requestFocus();
            return false;
        }
        Uri parsedUrl = Uri.parse(baseUrl);
        if (!("http".equalsIgnoreCase(parsedUrl.getScheme()) || "https".equalsIgnoreCase(parsedUrl.getScheme()))
                || parsedUrl.getHost() == null) {
            status.setText("Enter a valid host URL, including http:// or https://");
            hostUrl.requestFocus();
            return false;
        }
        if (code.isEmpty()) {
            status.setText("Enter a room code first");
            roomCode.requestFocus();
            return false;
        }
        return true;
    }

    private void saveFields(EditText hostUrl, EditText roomCode, EditText singerName) {
        getPreferences(MODE_PRIVATE).edit()
                .putString("hostUrl", hostUrl.getText().toString().trim())
                .putString("roomCode", roomCode.getText().toString().trim().toUpperCase())
                .putString("singerName", singerName.getText().toString().trim())
                .apply();
    }

    private LinearLayout.LayoutParams fieldParams() {
        return new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
    }

    private void updateSongResults(List<RoomClient.Song> songs) {
        catalog = songs == null ? new ArrayList<>() : new ArrayList<>(songs);
        if (songResults == null) return;
        songResults.removeAllViews();
        String query = songSearch == null ? "" : songSearch.getText().toString().trim().toLowerCase(Locale.US);
        int shown = 0;
        for (RoomClient.Song song : catalog) {
            String searchable = (song.title + " " + song.artist).toLowerCase(Locale.US);
            if (!query.isEmpty() && !searchable.contains(query)) continue;
            Button result = new Button(this);
            String label = song.artist.isEmpty() ? song.title : song.title + " — " + song.artist;
            result.setText("QUEUE  " + label);
            result.setContentDescription("Queue " + label);
            result.setOnClickListener(view -> {
                if (roomClient == null) {
                    status.setText("Join a room before queuing a song");
                    return;
                }
                queueSong(song.id, song.title, song.artist,
                        getPreferences(MODE_PRIVATE).getString("singerName", "Singer"));
                Toast.makeText(this, "Request submitted: " + song.title, Toast.LENGTH_SHORT).show();
            });
            songResults.addView(result, fieldParams());
            shown++;
            if (shown >= 12) break;
        }
        if (shown == 0) {
            TextView empty = new TextView(this);
            empty.setText(catalog.isEmpty() ? "Join a room to load its song library." : "No matching songs.");
            empty.setTextColor(Color.LTGRAY);
            songResults.addView(empty, fieldParams());
        }
    }

    private void searchYouTube() {
        if (roomClient == null) { status.setText("Join a room before searching YouTube"); return; }
        youtubeResults.removeAllViews();
        youtubeResults.addView(textView("Searching YouTube on the host PC…"), fieldParams());
        roomClient.searchYouTube(youtubeSearch.getText().toString(), (songs, error) -> runOnUiThread(() -> {
            youtubeResults.removeAllViews();
            if (error != null) { youtubeResults.addView(textView(error), fieldParams()); return; }
            if (songs.isEmpty()) { youtubeResults.addView(textView("No results found."), fieldParams()); return; }
            for (RoomClient.Song song : songs) {
                Button result = new Button(this);
                result.setText("IMPORT & QUEUE  " + song.title + " — " + song.artist);
                result.setContentDescription("Import and queue " + song.title);
                result.setOnClickListener(view -> roomClient.importYouTube(song.id,
                        getPreferences(MODE_PRIVATE).getString("singerName", "Singer"),
                        message -> runOnUiThread(() -> status.setText(message))));
                youtubeResults.addView(result, fieldParams());
            }
        }));
    }

    private TextView textView(String value) {
        TextView view = new TextView(this);
        view.setText(value);
        view.setTextColor(Color.LTGRAY);
        return view;
    }

    private void queueSong(String songId, String title, String artist, String singerName) {
        if (roomClient == null) {
            status.setText("Join a room before queuing a song");
            return;
        }
        String mode = duetMode != null && duetMode.isChecked() ? "duet" : "single";
        String partner = duetPartner == null ? "" : duetPartner.getText().toString().trim();
        String dedication = queueDedication == null ? "" : queueDedication.getText().toString().trim();
        roomClient.queueSong(songId, title, artist, singerName, mode, partner, dedication);
    }
}
