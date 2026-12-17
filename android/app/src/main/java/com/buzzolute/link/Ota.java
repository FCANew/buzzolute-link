package com.buzzolute.link;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Base64;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.PublicKey;
import java.security.Signature;
import java.security.spec.X509EncodedKeySpec;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * Minimal free OTA: web bundles are unzipped to filesDir/ota/<version> and served with
 * Capacitor's built-in serverBasePath. A staged bundle that never confirms (markReady) within
 * 2 launches is rolled back to the bundle inside the APK. Capacitor itself resets the path when
 * a new APK is installed.
 */
final class Ota {

    private static final String CAP_PREFS = com.getcapacitor.plugin.WebView.WEBVIEW_PREFS_NAME;
    private static final String CAP_PATH = com.getcapacitor.plugin.WebView.CAP_SERVER_PATH;
    private static final String PREFS = "bzl_ota";

    /**
     * Public half of the release signing key (ECDSA P-256). A bundle is only unpacked if its
     * signature over "<version>\n" + zip bytes verifies with this key, so nobody but the holder
     * of the private key (a GitHub Actions secret) can ship code to installed apps.
     */
    private static final String PUBLIC_KEY =
        "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEIuxPhEj7Zf9Be2aAdOogGlu4ydoEpjpvRv/7yfyNbva1aAdCjVvWC3cJQz0Lul09gwFxpcIq4pi4YQFVCOMo5w==";
    private static final long MAX_BUNDLE = 30L * 1024 * 1024;

    private Ota() {}

    private static boolean verify(File zip, String version, String sigB64) {
        if (sigB64 == null || sigB64.isEmpty()) return false;
        try {
            PublicKey key = KeyFactory.getInstance("EC").generatePublic(new X509EncodedKeySpec(Base64.decode(PUBLIC_KEY, Base64.DEFAULT)));
            Signature v = Signature.getInstance("SHA256withECDSA");
            v.initVerify(key);
            v.update((version + "\n").getBytes(StandardCharsets.UTF_8));
            try (InputStream in = new BufferedInputStream(new FileInputStream(zip))) {
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) > 0) v.update(buf, 0, n);
            }
            return v.verify(Base64.decode(sigB64, Base64.DEFAULT));
        } catch (Exception e) {
            return false;
        }
    }

    /** Only folders this class created and verified may be served. */
    static boolean isVerifiedBundle(Context c, String path) {
        try {
            File root = new File(c.getFilesDir(), "ota").getCanonicalFile();
            File dir = new File(path).getCanonicalFile();
            return root.equals(dir.getParentFile()) && new File(dir, ".signed").exists();
        } catch (IOException e) {
            return false;
        }
    }

    /** Called before the bridge starts: roll back a bundle that keeps failing. */
    static void bootCheck(Context c) {
        SharedPreferences p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String pending = p.getString("pending", null);
        if (pending == null) return;
        int boots = p.getInt("boots", 0) + 1;
        if (boots > 2) {
            c.getSharedPreferences(CAP_PREFS, Context.MODE_PRIVATE).edit().putString(CAP_PATH, "").commit();
            p.edit().remove("pending").remove("boots").putString("failed", p.getString("pendingVersion", "")).commit();
        } else {
            p.edit().putInt("boots", boots).commit();
        }
    }

    static void confirm(Context c) {
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove("pending").remove("boots").apply();
    }

    static String failedVersion(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("failed", "");
    }

    /** Use this bundle from the next launch on (until confirmed it stays "pending"). */
    static void stage(Context c, String path, String version) {
        if (!isVerifiedBundle(c, path)) return;
        c.getSharedPreferences(CAP_PREFS, Context.MODE_PRIVATE).edit().putString(CAP_PATH, path).commit();
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit()
            .putString("pending", path)
            .putString("pendingVersion", version)
            .putInt("boots", 0)
            .remove("failed")
            .commit();
    }

    static String download(Context c, String url, String version, String sig) throws IOException {
        if (!version.matches("[0-9A-Za-z._-]{1,32}")) throw new IOException("bad version");
        if (!url.startsWith("https://")) throw new IOException("https only");
        File root = new File(c.getFilesDir(), "ota");
        File dir = new File(root, version);
        File ok = new File(dir, ".signed");
        if (ok.exists()) return dir.getAbsolutePath();
        deleteRec(dir);
        if (!dir.mkdirs()) throw new IOException("mkdir failed");
        String canon = dir.getCanonicalPath() + File.separator;

        // 1) download to a temp file, 2) verify the signature, 3) only then unpack
        File tmp = new File(c.getCacheDir(), "ota-" + version + ".zip");
        HttpURLConnection con = (HttpURLConnection) new URL(url).openConnection();
        con.setConnectTimeout(15000);
        con.setReadTimeout(30000);
        con.setInstanceFollowRedirects(true);
        try {
            if (con.getResponseCode() != 200) throw new IOException("HTTP " + con.getResponseCode());
            try (InputStream in = new BufferedInputStream(con.getInputStream()); FileOutputStream fo = new FileOutputStream(tmp)) {
                byte[] buf = new byte[16384];
                long total = 0;
                int n;
                while ((n = in.read(buf)) > 0) {
                    total += n;
                    if (total > MAX_BUNDLE) throw new IOException("bundle too large");
                    fo.write(buf, 0, n);
                }
            }
        } finally {
            con.disconnect();
        }
        if (!verify(tmp, version, sig)) {
            tmp.delete();
            deleteRec(dir);
            throw new IOException("signature check failed");
        }
        try {
            try (InputStream in = new BufferedInputStream(new FileInputStream(tmp)); ZipInputStream z = new ZipInputStream(in)) {
                byte[] buf = new byte[16384];
                ZipEntry e;
                while ((e = z.getNextEntry()) != null) {
                    File out = new File(dir, e.getName());
                    if (!out.getCanonicalPath().startsWith(canon)) throw new IOException("bad entry");
                    if (e.isDirectory()) {
                        out.mkdirs();
                        continue;
                    }
                    File parent = out.getParentFile();
                    if (parent != null) parent.mkdirs();
                    try (FileOutputStream fo = new FileOutputStream(out)) {
                        int n;
                        while ((n = z.read(buf)) > 0) fo.write(buf, 0, n);
                    }
                }
            }
        } finally {
            tmp.delete();
        }
        if (!new File(dir, "index.html").exists()) {
            deleteRec(dir);
            throw new IOException("bundle has no index.html");
        }
        ok.createNewFile();
        // keep only this bundle and the one currently in use
        String current = c.getSharedPreferences(CAP_PREFS, Context.MODE_PRIVATE).getString(CAP_PATH, "");
        File[] all = root.listFiles();
        if (all != null) for (File f : all) {
            if (!f.equals(dir) && !f.getAbsolutePath().equals(current)) deleteRec(f);
        }
        return dir.getAbsolutePath();
    }

    /** Delete downloaded bundles that are neither in use nor staged. Returns bytes freed. */
    static long pruneUnused(Context c) {
        String current = c.getSharedPreferences(CAP_PREFS, Context.MODE_PRIVATE).getString(CAP_PATH, "");
        String pending = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("pending", "");
        File[] all = new File(c.getFilesDir(), "ota").listFiles();
        long freed = 0;
        if (all != null) for (File f : all) {
            String p = f.getAbsolutePath();
            if (p.equals(current) || p.equals(pending)) continue;
            freed += size(f);
            deleteRec(f);
        }
        return freed;
    }

    private static long size(File f) {
        if (f.isFile()) return f.length();
        long n = 0;
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) n += size(k);
        return n;
    }

    private static void deleteRec(File f) {
        if (f == null || !f.exists()) return;
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) deleteRec(k);
        f.delete();
    }
}
