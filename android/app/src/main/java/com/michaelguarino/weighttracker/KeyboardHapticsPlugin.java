package com.michaelguarino.weighttracker;

import android.os.Build;
import android.view.HapticFeedbackConstants;
import android.webkit.WebView;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "KeyboardHaptics")
public class KeyboardHapticsPlugin extends Plugin {

  @PluginMethod
  public void scrollTick(PluginCall call) {
    WebView webView = getBridge().getWebView();

    int effect = Build.VERSION.SDK_INT >= 30
        ? HapticFeedbackConstants.SEGMENT_TICK
        : HapticFeedbackConstants.KEYBOARD_TAP;

    webView.post(() -> webView.performHapticFeedback(effect));
    call.resolve();
  }
}
