package com.buzzolute.link;

import android.content.Context;
import android.util.AttributeSet;
import android.view.View;
import com.getcapacitor.CapacitorWebView;

/**
 * WebView that keeps reporting itself as visible while the app is in the background
 * or the screen is off, so the embedded YouTube player keeps playing audio.
 */
public class BuzzWebView extends CapacitorWebView {

    public BuzzWebView(Context context, AttributeSet attrs) {
        super(context, attrs);
    }

    @Override
    protected void onWindowVisibilityChanged(int visibility) {
        if (visibility != View.GONE) {
            super.onWindowVisibilityChanged(View.VISIBLE);
        }
    }

    @Override
    protected void onVisibilityChanged(View changedView, int visibility) {
        if (visibility != View.GONE) {
            super.onVisibilityChanged(changedView, View.VISIBLE);
        }
    }
}
