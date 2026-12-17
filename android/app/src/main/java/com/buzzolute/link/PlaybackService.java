package com.buzzolute.link;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.media.app.NotificationCompat.MediaStyle;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Foreground "media playback" service. It keeps the process (and the WebView that hosts the
 * YouTube player) alive while the screen is off, shows a media notification with lock-screen
 * controls, and forwards button presses back to JavaScript.
 */
public class PlaybackService extends Service {

    static final String ACTION_START = "bzl.START";
    static final String ACTION_UPDATE = "bzl.UPDATE";
    static final String ACTION_PLAY = "bzl.PLAY";
    static final String ACTION_PAUSE = "bzl.PAUSE";
    static final String ACTION_NEXT = "bzl.NEXT";
    static final String ACTION_PREV = "bzl.PREV";
    static final String ACTION_STOP = "bzl.STOP";

    private static final String CHANNEL = "playback";
    private static final int NOTIF_ID = 4711;
    private static volatile boolean running = false;

    private MediaSessionCompat session;
    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());

    private String title = "";
    private String artist = "";
    private String artworkUrl = null;
    private Bitmap artwork = null;
    private boolean playing = false;
    private long position = 0;
    private long duration = 0;
    private float rate = 1f;
    private String linkId = null;
    private long posAt = 0; // elapsedRealtime when `position` was reported
    private boolean inForeground = false;

    static boolean isRunning() {
        return running;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        running = true;
        createChannel();
        WidgetUpdater.updateAll(this); // widget buttons now talk to the service

        session = new MediaSessionCompat(this, "BuzzoluteLink");
        session.setCallback(
            new MediaSessionCompat.Callback() {
                @Override
                public void onPlay() {
                    BgAudioPlugin.emit("play", null);
                }

                @Override
                public void onPause() {
                    BgAudioPlugin.emit("pause", null);
                }

                @Override
                public void onSkipToNext() {
                    BgAudioPlugin.emit("next", null);
                }

                @Override
                public void onSkipToPrevious() {
                    BgAudioPlugin.emit("prev", null);
                }

                @Override
                public void onSeekTo(long pos) {
                    BgAudioPlugin.emit("seek", pos);
                }

                @Override
                public void onStop() {
                    BgAudioPlugin.emit("stop", null);
                }
            }
        );
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        session.setSessionActivity(PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        session.setActive(true);

        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "BuzzoluteLink:playback");
        wakeLock.setReferenceCounted(false);
        WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        if (wm != null) {
            wifiLock = wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "BuzzoluteLink:wifi");
            wifiLock.setReferenceCounted(false);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;

        // Must call startForeground quickly after startForegroundService().
        if (!inForeground) goForeground();

        if (action == null) return START_NOT_STICKY;
        switch (action) {
            case ACTION_START:
                String newTitle = intent.getStringExtra("title");
                title = newTitle != null ? newTitle : "";
                String a = intent.getStringExtra("artist");
                artist = a != null ? a : "";
                String art = intent.getStringExtra("artwork");
                if (art != null && !art.equals(artworkUrl)) {
                    artworkUrl = art;
                    artwork = null;
                    loadArtwork(art);
                }
                readState(intent);
                break;
            case ACTION_UPDATE:
                readState(intent);
                break;
            case ACTION_PLAY:
                BgAudioPlugin.emit("play", null);
                break;
            case ACTION_PAUSE:
                BgAudioPlugin.emit("pause", null);
                break;
            case ACTION_NEXT:
                BgAudioPlugin.emit("next", null);
                break;
            case ACTION_PREV:
                BgAudioPlugin.emit("prev", null);
                break;
            case ACTION_STOP:
                BgAudioPlugin.emit("stop", null);
                stopSelf();
                return START_NOT_STICKY;
        }
        refresh();
        return START_NOT_STICKY;
    }

    private void readState(Intent i) {
        long now = android.os.SystemClock.elapsedRealtime();
        if (!i.hasExtra("position") && playing && posAt > 0) {
            // play/pause from the notification: freeze the extrapolated position
            position += (long) (Math.min(now - posAt, 15 * 60 * 1000L) * rate);
            posAt = now;
        }
        playing = i.getBooleanExtra("playing", playing);
        if (i.hasExtra("position")) posAt = now;
        String id = i.getStringExtra("id");
        if (id != null && !id.isEmpty()) linkId = id;
        position = i.getLongExtra("position", position);
        duration = i.getLongExtra("duration", duration);
        rate = i.getFloatExtra("rate", rate);
        if (playing) {
            if (!wakeLock.isHeld()) wakeLock.acquire(6 * 60 * 60 * 1000L);
            if (wifiLock != null && !wifiLock.isHeld()) wifiLock.acquire();
        } else {
            if (wakeLock.isHeld()) wakeLock.release();
            if (wifiLock != null && wifiLock.isHeld()) wifiLock.release();
        }
        saveLast(false);
    }

    /**
     * Remember the exact position natively. JS timers are throttled while the app is in the
     * background, so when the app is swiped away we extrapolate from the last report.
     */
    private void saveLast(boolean sync) {
        if (linkId == null) return;
        long pos = position;
        if (playing && posAt > 0) {
            long dt = android.os.SystemClock.elapsedRealtime() - posAt;
            pos += (long) (Math.min(dt, 15 * 60 * 1000L) * rate);
        }
        if (duration > 0) pos = Math.min(pos, duration);
        android.content.SharedPreferences.Editor e = getSharedPreferences("bzl_last", Context.MODE_PRIVATE)
            .edit()
            .putString("id", linkId)
            .putLong("t", pos)
            .putLong("d", duration)
            .putLong("at", System.currentTimeMillis());
        if (sync) e.commit();
        else e.apply();
    }

    private void refresh() {
        MediaMetadataCompat.Builder md = new MediaMetadataCompat.Builder()
            .putString(MediaMetadataCompat.METADATA_KEY_TITLE, title)
            .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, artist)
            .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, "BuzzoluteLink");
        if (duration > 0) md.putLong(MediaMetadataCompat.METADATA_KEY_DURATION, duration);
        if (artwork != null) md.putBitmap(MediaMetadataCompat.METADATA_KEY_ART, artwork);
        session.setMetadata(md.build());

        long actions = PlaybackStateCompat.ACTION_PLAY | PlaybackStateCompat.ACTION_PAUSE | PlaybackStateCompat.ACTION_PLAY_PAUSE |
            PlaybackStateCompat.ACTION_SKIP_TO_NEXT | PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS | PlaybackStateCompat.ACTION_SEEK_TO |
            PlaybackStateCompat.ACTION_STOP;
        session.setPlaybackState(
            new PlaybackStateCompat.Builder()
                .setActions(actions)
                .setState(
                    playing ? PlaybackStateCompat.STATE_PLAYING : PlaybackStateCompat.STATE_PAUSED,
                    position,
                    playing ? rate : 0f,
                    SystemClock.elapsedRealtime()
                )
                .build()
        );

        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        nm.notify(NOTIF_ID, build());
    }

    private PendingIntent pi(String action, int code) {
        Intent i = new Intent(this, PlaybackService.class).setAction(action);
        return PendingIntent.getService(this, code, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private Notification build() {
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent content = PendingIntent.getActivity(this, 1, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        NotificationCompat.Builder b = new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_bzl)
            .setContentTitle(title.isEmpty() ? "BuzzoluteLink" : title)
            .setContentText(artist)
            .setSubText("BuzzoluteLink")
            .setContentIntent(content)
            .setDeleteIntent(pi(ACTION_STOP, 9))
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setOngoing(playing)
            .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
            .addAction(android.R.drawable.ic_media_previous, "ก่อนหน้า", pi(ACTION_PREV, 2))
            .addAction(
                playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                playing ? "หยุด" : "เล่น",
                pi(playing ? ACTION_PAUSE : ACTION_PLAY, 3)
            )
            .addAction(android.R.drawable.ic_media_next, "ถัดไป", pi(ACTION_NEXT, 4))
            .setStyle(new MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0, 1, 2));
        if (artwork != null) b.setLargeIcon(artwork);
        return b.build();
    }

    private void goForeground() {
        Notification n = build();
        int type = Build.VERSION.SDK_INT >= 29 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK : 0;
        ServiceCompat.startForeground(this, NOTIF_ID, n, type);
        inForeground = true;
    }

    private void loadArtwork(final String url) {
        io.execute(() -> {
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                c.setConnectTimeout(8000);
                c.setReadTimeout(8000);
                try (InputStream in = c.getInputStream()) {
                    final Bitmap bmp = BitmapFactory.decodeStream(in);
                    main.post(() -> {
                        if (url.equals(artworkUrl) && running) {
                            artwork = bmp;
                            refresh();
                        }
                    });
                }
            } catch (Exception ignored) {}
        });
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "กำลังเล่น", NotificationManager.IMPORTANCE_LOW);
            ch.setDescription("ตัวควบคุมการเล่นของ BuzzoluteLink");
            ch.setShowBadge(false);
            ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).createNotificationChannel(ch);
        }
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // App swiped away from recents: save where we are, then stop playback completely.
        saveLast(true);
        BgAudioPlugin.emit("pause", null);
        stopSelf();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        saveLast(true);
        running = false;
        inForeground = false;
        WidgetUpdater.setPlaying(this, false);
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        if (wifiLock != null && wifiLock.isHeld()) wifiLock.release();
        session.setActive(false);
        session.release();
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        io.shutdownNow();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
