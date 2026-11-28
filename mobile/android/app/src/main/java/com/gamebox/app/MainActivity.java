package com.gamebox.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(GameBoxNativePlugin.class);
        super.onCreate(savedInstanceState);
        // 让系统为状态栏预留空间（配合页面 CSS 安全区变量，双保险防挖孔遮挡）
        try { getWindow().setDecorFitsSystemWindows(true); } catch (Exception e) { /* ignore */ }
    }
}
