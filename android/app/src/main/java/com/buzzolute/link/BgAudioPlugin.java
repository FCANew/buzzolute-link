package com.buzzolute.link;

import android.annotation.SuppressLint;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "BgAudio")
public class BgAudioPlugin extends Plugin {

    private static BgAudioPlugin instance;

    @Override
    public void load() {
        instance = this;
        handleWidgetIntent(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        handleWidgetIntent(intent);
    }

    /** A widget button opened the app (player was not running): forward the action to JS. */
    private void handleWidgetIntent(Intent intent) {
        if (intent == null) return;
        String a = intent.getStringExtra(WidgetUpdater.EXTRA_ACTION);
        if (a == null) return;
        intent.removeExtra(WidgetUpdater.EXTRA_ACTION);
        JSObject o = new JSObject();
        o.put("action", a);
        o.put("fromWidget", true);
        notifyListeners("action", o, true);
    }

    // ---- backup: share a JSON file to Drive / LINE / Files ----
    @PluginMethod
    public void shareFile(PluginCall call) {
        String name = call.getString("name", "backup.json");
        String text = call.getString("text", "");
        if (!name.matches("[0-9A-Za-z._-]{1,80}")) {
            call.reject("bad name");
            return;
        }
        try {
            java.io.File dir = new java.io.File(getContext().getCacheDir(), "share");
            dir.mkdirs();
            java.io.File f = new java.io.File(dir, name);
            try (java.io.FileOutputStream o = new java.io.FileOutputStream(f)) {
                o.write(text.getBytes(java.nio.charset.StandardCharsets.UTF_8));
            }
            android.net.Uri uri = androidx.core.content.FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType("application/json");
            send.putExtra(Intent.EXTRA_STREAM, uri);
            send.putExtra(Intent.EXTRA_SUBJECT, name);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(send, "บันทึกไฟล์สำรอง");
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(chooser);
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage() == null ? e.toString() : e.getMessage());
        }
    }

    // ---- OTA (patch updates) ----
    @PluginMethod
    public void otaDownload(PluginCall call) {
        String url = call.getString("url");
        String version = call.getString("version");
        if (url == null || version == null) {
            call.reject("url/version required");
            return;
        }
        new Thread(() -> {
            try {
                String path = Ota.download(getContext(), url, version, call.getString("sig", ""));
                JSObject r = new JSObject();
                r.put("path", path);
                call.resolve(r);
            } catch (Exception e) {
                call.reject(e.getMessage() == null ? e.toString() : e.getMessage());
            }
        }).start();
    }

    @PluginMethod
    public void otaStage(PluginCall call) {
        Ota.stage(getContext(), call.getString("path", ""), call.getString("version", ""));
        call.resolve();
    }

    @PluginMethod
    public void otaApply(PluginCall call) {
        String path = call.getString("path", "");
        if (!Ota.isVerifiedBundle(getContext(), path)) {
            call.reject("unverified bundle");
            return;
        }
        call.resolve();
        getActivity().runOnUiThread(() -> getBridge().setServerBasePath(path));
    }

    @PluginMethod
    public void otaConfirm(PluginCall call) {
        Ota.confirm(getContext());
        JSObject r = new JSObject();
        r.put("failed", Ota.failedVersion(getContext()));
        r.put("build", BuildConfig.VERSION_CODE);
        call.resolve(r);
    }

    /** HTTP/image cache + temp files + unused OTA bundles. Never touches localStorage/Preferences. */
    @PluginMethod
    public void clearCache(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            long freed = 0;
            try {
                freed += sizeOf(getContext().getCacheDir());
                getBridge().getWebView().clearCache(true);
                java.io.File[] kids = getContext().getCacheDir().listFiles();
                if (kids != null) for (java.io.File k : kids) deleteRec(k);
                freed += Ota.pruneUnused(getContext());
            } catch (Exception ignored) {}
            JSObject r = new JSObject();
            r.put("freed", freed);
            call.resolve(r);
        });
    }

    private static long sizeOf(java.io.File f) {
        if (f == null || !f.exists()) return 0;
        if (f.isFile()) return f.length();
        long n = 0;
        java.io.File[] kids = f.listFiles();
        if (kids != null) for (java.io.File k : kids) n += sizeOf(k);
        return n;
    }

    private static void deleteRec(java.io.File f) {
        java.io.File[] kids = f.listFiles();
        if (kids != null) for (java.io.File k : kids) deleteRec(k);
        f.delete();
    }

    /** Last position the playback service saw (survives the app being swiped away). */
    @PluginMethod
    public void lastPosition(PluginCall call) {
        android.content.SharedPreferences p = getContext().getSharedPreferences("bzl_last", Context.MODE_PRIVATE);
        JSObject r = new JSObject();
        r.put("id", p.getString("id", ""));
        r.put("t", p.getLong("t", 0) / 1000.0);
        r.put("d", p.getLong("d", 0) / 1000.0);
        r.put("at", p.getLong("at", 0));
        call.resolve(r);
    }

    @PluginMethod
    public void lastCrash(PluginCall call) {
        java.io.File f = new java.io.File(getContext().getFilesDir(), "last_crash.txt");
        JSObject r = new JSObject();
        String text = "";
        if (f.exists()) {
            try {
                text = new String(java.nio.file.Files.readAllBytes(f.toPath()), "UTF-8");
            } catch (Exception ignored) {}
            if (Boolean.TRUE.equals(call.getBoolean("clear", false))) f.delete();
        }
        r.put("text", text);
        call.resolve(r);
    }

    @PluginMethod
    public void widget(PluginCall call) {
        WidgetUpdater.save(
            getContext(),
            call.getString("id", ""),
            call.getString("title", ""),
            call.getString("subtitle", ""),
            call.getString("pack", ""),
            call.getString("next", ""),
            call.getString("artwork", null),
            call.getBoolean("playing", false),
            (long) (call.getDouble("position", 0.0) * 1000),
            (long) (call.getDouble("duration", 0.0) * 1000)
        );
        call.resolve();
    }

    /** Called by PlaybackService when the user presses a notification / headset button. */
    static void emit(String action, Long positionMs) {
        if (instance == null) return;
        JSObject o = new JSObject();
        o.put("action", action);
        if (positionMs != null) o.put("position", positionMs / 1000.0);
        instance.notifyListeners("action", o, true);
    }

    @Override
    public Boolean shouldOverrideLoad(Uri url) {
        // Let YouTube embed iframes load inside the WebView instead of being bounced to an external app.
        String host = url.getHost();
        String path = url.getPath();
        if (host != null && path != null && (host.endsWith("youtube.com") || host.endsWith("youtube-nocookie.com")) && path.startsWith("/embed/")) {
            return false;
        }
        return null;
    }

    private Intent baseIntent(PluginCall call, String action) {
        Intent i = new Intent(getContext(), PlaybackService.class);
        i.setAction(action);
        i.putExtra("playing", call.getBoolean("playing", false));
        i.putExtra("position", (long) (call.getDouble("position", 0.0) * 1000));
        i.putExtra("duration", (long) (call.getDouble("duration", 0.0) * 1000));
        i.putExtra("rate", call.getFloat("rate", 1f));
        String id = call.getString("id");
        if (id != null) i.putExtra("id", id);
        return i;
    }

    @PluginMethod
    public void start(PluginCall call) {
        Intent i = baseIntent(call, PlaybackService.ACTION_START);
        i.putExtra("title", call.getString("title", ""));
        i.putExtra("artist", call.getString("artist", ""));
        i.putExtra("artwork", call.getString("artwork", null));
        try {
            ContextCompat.startForegroundService(getContext(), i);
            call.resolve();
        } catch (Exception e) {
            call.reject("start failed: " + e.getMessage());
        }
    }

    @PluginMethod
    public void update(PluginCall call) {
        if (!PlaybackService.isRunning()) {
            call.resolve();
            return;
        }
        Intent i = baseIntent(call, PlaybackService.ACTION_UPDATE);
        try {
            getContext().startService(i);
        } catch (Exception ignored) {}
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getContext().stopService(new Intent(getContext(), PlaybackService.class));
        call.resolve();
    }

    private boolean ignoring() {
        PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
        return pm != null && pm.isIgnoringBatteryOptimizations(getContext().getPackageName());
    }

    @PluginMethod
    public void isIgnoringBatteryOptimizations(PluginCall call) {
        JSObject r = new JSObject();
        r.put("ignoring", ignoring());
        call.resolve(r);
    }

    @SuppressLint("BatteryLife")
    @PluginMethod
    public void requestIgnoreBatteryOptimizations(PluginCall call) {
        if (!ignoring()) {
            try {
                Intent i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                i.setData(Uri.parse("package:" + getContext().getPackageName()));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(i);
            } catch (Exception e) {
                Intent i = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(i);
            }
        }
        JSObject r = new JSObject();
        r.put("ignoring", ignoring());
        call.resolve(r);
    }
}
