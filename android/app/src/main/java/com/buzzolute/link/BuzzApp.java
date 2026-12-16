package com.buzzolute.link;

import android.app.Application;
import java.io.File;
import java.io.FileWriter;
import java.io.PrintWriter;

/** Records the last crash so it can be shown (and copied) in Settings. */
public class BuzzApp extends Application {

    @Override
    public void onCreate() {
        super.onCreate();
        final Thread.UncaughtExceptionHandler prev = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((t, e) -> {
            try (PrintWriter w = new PrintWriter(new FileWriter(new File(getFilesDir(), "last_crash.txt")))) {
                w.println(new java.util.Date() + " thread=" + t.getName() + " v" + BuildConfig.VERSION_NAME);
                e.printStackTrace(w);
            } catch (Throwable ignored) {}
            if (prev != null) prev.uncaughtException(t, e);
        });
    }
}
