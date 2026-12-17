package com.buzzolute.link;

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.webkit.WebSettings;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        Ota.bootCheck(this);
        registerPlugin(BgAudioPlugin.class);
        super.onCreate(savedInstanceState);

        WebSettings s = getBridge().getWebView().getSettings();
        s.setMediaPlaybackRequiresUserGesture(false);
        applyFontScale(s);

        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(this, new String[] { Manifest.permission.POST_NOTIFICATIONS }, 7);
        }
    }

    /** Follow the phone's font size setting (capped so layouts stay intact). */
    private void applyFontScale(WebSettings s) {
        float scale = getResources().getConfiguration().fontScale;
        s.setTextZoom(Math.round(Math.max(1f, Math.min(scale, 1.3f)) * 100));
    }

    @Override
    public void onConfigurationChanged(android.content.res.Configuration c) {
        super.onConfigurationChanged(c);
        if (getBridge() != null && getBridge().getWebView() != null) applyFontScale(getBridge().getWebView().getSettings());
    }

    @Override
    public void onPause() {
        super.onPause();
        // keep JS timers + media running in the background
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().resumeTimers();
        }
    }

    @Override
    public void onStop() {
        super.onStop();
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().onResume();
            getBridge().getWebView().resumeTimers();
        }
    }
}
