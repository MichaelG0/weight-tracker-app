package com.michaelguarino.weightphase;

import android.os.Bundle;
import android.view.View;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

  @Override
  public void onCreate(Bundle savedInstanceState) {
    registerPlugin(KeyboardHapticsPlugin.class);
    super.onCreate(savedInstanceState);
    // Android 12+ stretches the whole WebView (header and tab bar included) on overscroll.
    getBridge().getWebView().setOverScrollMode(View.OVER_SCROLL_NEVER);
    // Native WebView scrollbars ignore CSS on older WebView builds, so disable them here.
    getBridge().getWebView().setVerticalScrollBarEnabled(false);
    getBridge().getWebView().setHorizontalScrollBarEnabled(false);
  }
}
