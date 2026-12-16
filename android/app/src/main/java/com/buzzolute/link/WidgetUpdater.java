package com.buzzolute.link;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Shader;
import android.view.View;
import android.widget.RemoteViews;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Renders both home-screen widgets from the state the web app pushes in. */
public final class WidgetUpdater {

    static final String PREFS = "bzl_widget";
    static final String EXTRA_ACTION = "bzl_widget_action";
    private static final ExecutorService io = Executors.newSingleThreadExecutor();

    private WidgetUpdater() {}

    static boolean hasWidgets(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        return m.getAppWidgetIds(new ComponentName(c, BuzzWidgetSmall.class)).length > 0 ||
            m.getAppWidgetIds(new ComponentName(c, BuzzWidgetLarge.class)).length > 0;
    }

    /** Save new state (called from the plugin) and redraw. Downloads artwork when the clip changed. */
    static void save(final Context c, String id, String title, String subtitle, String pack, String next, String artUrl, boolean playing, long posMs, long durMs) {
        final SharedPreferences p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String oldArt = p.getString("artUrl", null);
        p.edit()
            .putString("id", id)
            .putString("title", title)
            .putString("subtitle", subtitle)
            .putString("pack", pack)
            .putString("next", next)
            .putBoolean("playing", playing)
            .putLong("pos", posMs)
            .putLong("dur", durMs)
            .apply();
        updateAll(c);
        if (artUrl != null && !artUrl.equals(oldArt) && hasWidgets(c)) {
            final String url = artUrl;
            io.execute(() -> {
                Bitmap b = download(url);
                if (b == null) return;
                try (FileOutputStream out = new FileOutputStream(new File(c.getFilesDir(), "widget_art.png"))) {
                    rounded(b, 28).compress(Bitmap.CompressFormat.PNG, 100, out);
                    p.edit().putString("artUrl", url).apply();
                } catch (Exception ignored) {}
                updateAll(c);
            });
        }
    }

    static void setPlaying(Context c, boolean playing) {
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean("playing", playing).apply();
        updateAll(c);
    }

    static void updateAll(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        int[] small = m.getAppWidgetIds(new ComponentName(c, BuzzWidgetSmall.class));
        int[] large = m.getAppWidgetIds(new ComponentName(c, BuzzWidgetLarge.class));
        if (small.length > 0) m.updateAppWidget(small, build(c, false));
        if (large.length > 0) m.updateAppWidget(large, build(c, true));
    }

    static RemoteViews build(Context c, boolean large) {
        SharedPreferences p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String title = p.getString("title", "");
        boolean empty = title.isEmpty();
        boolean running = PlaybackService.isRunning();
        boolean playing = running && p.getBoolean("playing", false);
        long pos = p.getLong("pos", 0);
        long dur = p.getLong("dur", 0);

        RemoteViews v = new RemoteViews(c.getPackageName(), large ? R.layout.widget_large : R.layout.widget_small);
        v.setTextViewText(R.id.w_title, empty ? "BuzzoluteLink" : title);
        v.setTextViewText(R.id.w_sub, empty ? "แตะเพื่อเริ่มฟัง" : (playing ? "กำลังเล่น · " : "") + p.getString(large ? "subtitle" : "pack", ""));
        v.setImageViewResource(R.id.w_play, playing ? R.drawable.ic_w_pause : R.drawable.ic_w_play);

        File art = new File(c.getFilesDir(), "widget_art.png");
        Bitmap bmp = art.exists() && !empty ? BitmapFactory.decodeFile(art.getAbsolutePath()) : null;
        if (bmp != null) v.setImageViewBitmap(R.id.w_art, bmp);
        else v.setImageViewResource(R.id.w_art, R.mipmap.ic_launcher_round);

        PendingIntent open = activity(c, null, 10);
        v.setOnClickPendingIntent(R.id.w_root, open);
        v.setOnClickPendingIntent(R.id.w_play, action(c, playing ? "pause" : "play", running, 11));

        if (large) {
            v.setTextViewText(R.id.w_pack, p.getString("pack", "BuzzoluteLink"));
            int pct = dur > 0 ? (int) Math.min(1000, pos * 1000 / dur) : 0;
            v.setProgressBar(R.id.w_progress, 1000, pct, false);
            v.setTextViewText(R.id.w_left, dur > 0 ? left(pos, dur) : "");
            String next = p.getString("next", "");
            v.setTextViewText(R.id.w_next, next.isEmpty() ? "ฟังครบทุกคลิปแล้ว 🎉" : "ถัดไป: " + next);
            v.setOnClickPendingIntent(R.id.w_prev, action(c, "prev", running, 12));
            v.setOnClickPendingIntent(R.id.w_nextbtn, action(c, "next", running, 13));
            v.setViewVisibility(R.id.w_progress, empty ? View.GONE : View.VISIBLE);
        }
        return v;
    }

    private static String left(long pos, long dur) {
        long m = Math.round(Math.max(0, dur - pos) / 60000.0);
        if (m >= 60) return "เหลือ " + (m / 60) + " ชม. " + (m % 60) + " นาที";
        if (m < 1) return "ใกล้จบแล้ว";
        return "เหลือ " + m + " นาที";
    }

    /** While the player service runs, buttons talk to it directly; otherwise they open the app and start playing. */
    private static PendingIntent action(Context c, String a, boolean running, int code) {
        if (running) {
            String act = a.equals("play") ? PlaybackService.ACTION_PLAY : a.equals("pause") ? PlaybackService.ACTION_PAUSE
                : a.equals("next") ? PlaybackService.ACTION_NEXT : PlaybackService.ACTION_PREV;
            Intent i = new Intent(c, PlaybackService.class).setAction(act);
            return PendingIntent.getService(c, code, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        }
        return activity(c, a, code);
    }

    private static PendingIntent activity(Context c, String a, int code) {
        Intent i = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (a != null) i.putExtra(EXTRA_ACTION, a);
        i.setAction(a != null ? "bzl.widget." + a : Intent.ACTION_MAIN);
        return PendingIntent.getActivity(c, code, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static Bitmap download(String url) {
        try {
            HttpURLConnection con = (HttpURLConnection) new URL(url).openConnection();
            con.setConnectTimeout(8000);
            con.setReadTimeout(8000);
            try (InputStream in = con.getInputStream()) {
                Bitmap b = BitmapFactory.decodeStream(in);
                if (b == null) return null;
                // hqdefault is 4:3 with letterbox bars → crop to a centred square
                int s = Math.min(b.getWidth(), (int) (b.getHeight() * 0.75));
                Bitmap sq = Bitmap.createBitmap(b, (b.getWidth() - s) / 2, (b.getHeight() - s) / 2, s, s);
                return Bitmap.createScaledBitmap(sq, 240, 240, true);
            }
        } catch (Exception e) {
            return null;
        }
    }

    private static Bitmap rounded(Bitmap src, float r) {
        Bitmap out = Bitmap.createBitmap(src.getWidth(), src.getHeight(), Bitmap.Config.ARGB_8888);
        Canvas cv = new Canvas(out);
        Paint pt = new Paint(Paint.ANTI_ALIAS_FLAG);
        pt.setShader(new BitmapShader(src, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP));
        cv.drawRoundRect(new RectF(0, 0, src.getWidth(), src.getHeight()), r, r, pt);
        return out;
    }
}
