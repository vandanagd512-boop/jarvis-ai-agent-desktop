import os
import subprocess
import shutil
from pathlib import Path

# Paths to tools
JAVA_HOME = Path(r"C:\Program Files\Android\Android Studio1\jbr")
JAVAC = JAVA_HOME / "bin" / "javac.exe"
KEYTOOL = JAVA_HOME / "bin" / "keytool.exe"

# Set JAVA_HOME and update PATH for child processes (d8.bat, apksigner.bat)
os.environ["JAVA_HOME"] = str(JAVA_HOME)
os.environ["PATH"] = f"{JAVA_HOME / 'bin'};{os.environ.get('PATH', '')}"

ANDROID_SDK = Path(r"C:\Users\DELL\AppData\Local\Android\Sdk")
BUILD_TOOLS = ANDROID_SDK / "build-tools" / "34.0.0"
AAPT2 = BUILD_TOOLS / "aapt2.exe"
AAPT = BUILD_TOOLS / "aapt.exe"
D8 = BUILD_TOOLS / "d8.bat"
ZIPALIGN = BUILD_TOOLS / "zipalign.exe"
APKSIGNER = BUILD_TOOLS / "apksigner.bat"
ANDROID_JAR = ANDROID_SDK / "platforms" / "android-34" / "android.jar"

PROJECT_DIR = Path(r"C:\jarvis ai agent desktop\android-project")

def setup_dirs():
    if PROJECT_DIR.exists():
        shutil.rmtree(PROJECT_DIR)
    
    (PROJECT_DIR / "src" / "com" / "jarvis" / "assistant").mkdir(parents=True, exist_ok=True)
    (PROJECT_DIR / "res" / "values").mkdir(parents=True, exist_ok=True)
    (PROJECT_DIR / "res" / "xml").mkdir(parents=True, exist_ok=True)
    (PROJECT_DIR / "res" / "drawable").mkdir(parents=True, exist_ok=True)
    (PROJECT_DIR / "bin").mkdir(parents=True, exist_ok=True)

    # Copy real app icon to res/drawable/app_icon.png
    src_icon = Path(r"C:\jarvis ai agent desktop\public\icon-192.png")
    if src_icon.exists():
        shutil.copy(src_icon, PROJECT_DIR / "res" / "drawable" / "app_icon.png")

def write_sources():
    # 1. AndroidManifest.xml
    manifest_content = """<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="com.jarvis.assistant"
    android:versionCode="9"
    android:versionName="9.0">

    <uses-sdk android:minSdkVersion="24" android:targetSdkVersion="34" />

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.RECORD_AUDIO" />
    <uses-permission android:name="android.permission.CAMERA" />
    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />
    <uses-permission android:name="android.permission.WAKE_LOCK" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MICROPHONE" />
    <uses-permission android:name="android.permission.VIBRATE" />
    <uses-permission android:name="android.permission.READ_CONTACTS" />

    <queries>
        <intent>
            <action android:name="android.speech.RecognitionService" />
        </intent>
    </queries>

    <application
        android:label="@string/app_name"
        android:icon="@drawable/app_icon"
        android:theme="@android:style/Theme.NoTitleBar.Fullscreen"
        android:usesCleartextTraffic="true">

        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:configChanges="orientation|screenSize|keyboardHidden">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>

        <service
            android:name=".JarvisVoiceService"
            android:foregroundServiceType="microphone"
            android:exported="false" />

        <service
            android:name=".JarvisAccessibilityService"
            android:label="@string/app_name"
            android:permission="android.permission.BIND_ACCESSIBILITY_SERVICE"
            android:exported="true">
            <intent-filter>
                <action android:name="android.accessibilityservice.AccessibilityService" />
            </intent-filter>
            <meta-data
                android:name="android.accessibilityservice"
                android:resource="@xml/accessibility_service_config" />
        </service>

    </application>
</manifest>
"""
    with open(PROJECT_DIR / "AndroidManifest.xml", "w", encoding="utf-8") as f:
        f.write(manifest_content)

    # 2. strings.xml
    strings_content = """<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">JARVIS Assistant</string>
    <string name="accessibility_service_description">JARVIS automated assistant for hands-free WhatsApp messaging and voice control for blind users.</string>
</resources>
"""
    with open(PROJECT_DIR / "res" / "values" / "strings.xml", "w", encoding="utf-8") as f:
        f.write(strings_content)

    # 3. accessibility_service_config.xml
    acc_config = """<?xml version="1.0" encoding="utf-8"?>
<accessibility-service xmlns:android="http://schemas.android.com/apk/res/android"
    android:description="@string/accessibility_service_description"
    android:accessibilityEventTypes="typeWindowStateChanged|typeWindowContentChanged"
    android:accessibilityFeedbackType="feedbackGeneric"
    android:notificationTimeout="50"
    android:accessibilityFlags="flagDefault|flagReportViewIds|flagRetrieveInteractiveWindows|flagIncludeNotImportantViews"
    android:canRetrieveWindowContent="true"
    android:canPerformGestures="true" />
"""
    with open(PROJECT_DIR / "res" / "xml" / "accessibility_service_config.xml", "w", encoding="utf-8") as f:
        f.write(acc_config)

    # 4. MainActivity.java
    main_activity = """package com.jarvis.assistant;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.view.WindowManager;
import android.widget.Toast;
import java.util.ArrayList;
import java.util.Locale;

public class MainActivity extends Activity implements RecognitionListener {
    private WebView webView;
    private SpeechRecognizer speechRecognizer;
    private Intent speechIntent;
    private boolean isListening = false;
    private Handler handler = new Handler(Looper.getMainLooper());

    public static class NativeListenerRunner implements Runnable {
        private MainActivity activity;
        public NativeListenerRunner(MainActivity a) {
            this.activity = a;
        }
        @Override
        public void run() {
            if (activity != null) {
                activity.executeStartListening();
            }
        }
    }

    public static class RestartListener implements Runnable {
        private MainActivity activity;
        public RestartListener(MainActivity a) {
            this.activity = a;
        }
        @Override
        public void run() {
            if (activity != null) {
                activity.startNativeListening();
            }
        }
    }

    public static class JSDispatcher implements Runnable {
        private WebView wv;
        private String js;
        public JSDispatcher(WebView w, String code) {
            this.wv = w;
            this.js = code;
        }
        @Override
        public void run() {
            if (wv != null && js != null) {
                wv.evaluateJavascript(js, null);
            }
        }
    }

    public static class ContactBridge {
        private MainActivity activity;
        public ContactBridge(MainActivity act) {
            this.activity = act;
        }

        @android.webkit.JavascriptInterface
        public String getContactNumber(String queryName) {
            if (queryName == null || queryName.trim().isEmpty()) return "";
            String q = queryName.trim().toLowerCase();
            try {
                android.content.ContentResolver cr = activity.getContentResolver();
                android.database.Cursor cursor = cr.query(
                    android.provider.ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                    new String[]{
                        android.provider.ContactsContract.CommonDataKinds.Phone.NUMBER,
                        android.provider.ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME
                    },
                    null,
                    null,
                    null
                );
                if (cursor != null) {
                    while (cursor.moveToNext()) {
                        String number = cursor.getString(0);
                        String name = cursor.getString(1);
                        if (name != null) {
                            String nameLower = name.toLowerCase().trim();
                            if (nameLower.contains(q) || q.contains(nameLower)) {
                                cursor.close();
                                if (number != null) {
                                    return number.replaceAll("[^0-9+]", "");
                                }
                            }
                        }
                    }
                    cursor.close();
                }
            } catch (Exception e) {}
            return "";
        }

        @android.webkit.JavascriptInterface
        public void openWhatsAppDirect(String phone, String text) {
            try {
                String cleanPhone = phone != null ? phone.replaceAll("[^0-9]", "") : "";
                String encText = java.net.URLEncoder.encode(text != null ? text : "", "UTF-8");
                android.net.Uri uri = android.net.Uri.parse("whatsapp://send?phone=" + cleanPhone + "&text=" + encText);
                android.content.Intent intent = new android.content.Intent(android.content.Intent.ACTION_VIEW, uri);
                intent.setPackage("com.whatsapp");
                intent.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
                activity.startActivity(intent);
            } catch (Exception e) {
                try {
                    String cleanPhone = phone != null ? phone.replaceAll("[^0-9]", "") : "";
                    String encText = java.net.URLEncoder.encode(text != null ? text : "", "UTF-8");
                    android.net.Uri uri = android.net.Uri.parse("https://api.whatsapp.com/send?phone=" + cleanPhone + "&text=" + encText);
                    android.content.Intent fallback = new android.content.Intent(android.content.Intent.ACTION_VIEW, uri);
                    fallback.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
                    activity.startActivity(fallback);
                } catch (Exception ex) {}
            }
        }

        @android.webkit.JavascriptInterface
        public void triggerListening() {
            activity.runOnUiThread(new RestartListener(activity));
        }

        @android.webkit.JavascriptInterface
        public void startVoicePrompt() {
            if (activity != null) {
                activity.runOnUiThread(new NativeListenerRunner(activity));
            }
        }

        @android.webkit.JavascriptInterface
        public boolean isNative() {
            return true;
        }
    }

    public static class JarvisChromeClient extends WebChromeClient {
        @Override
        public void onPermissionRequest(PermissionRequest request) {
            if (request != null) {
                request.grant(request.getResources());
            }
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        try {
            Intent voiceIntent = new Intent(this, JarvisVoiceService.class);
            startService(voiceIntent);
        } catch (Exception e) {}

        webView = new WebView(this);
        setContentView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        webView.clearCache(true);

        webView.setWebChromeClient(new JarvisChromeClient());
        webView.setWebViewClient(new WebViewClient());
        webView.addJavascriptInterface(new ContactBridge(this), "AndroidContactBridge");

        try {
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.M) {
                if (checkSelfPermission(android.Manifest.permission.READ_CONTACTS) != android.content.pm.PackageManager.PERMISSION_GRANTED ||
                    checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[]{android.Manifest.permission.READ_CONTACTS, android.Manifest.permission.RECORD_AUDIO}, 101);
                }
            }
        } catch (Exception e) {}

        initSpeech();
        webView.loadUrl("https://jarvis-ai-agent-desktop.vercel.app/");
    }

    private void initSpeech() {
        try {
            if (speechRecognizer != null) {
                try { speechRecognizer.destroy(); } catch (Exception e) {}
                speechRecognizer = null;
            }
            if (SpeechRecognizer.isRecognitionAvailable(this)) {
                speechRecognizer = SpeechRecognizer.createSpeechRecognizer(this);
                speechRecognizer.setRecognitionListener(this);
                speechIntent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                speechIntent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                speechIntent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault());
                speechIntent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
                speechIntent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
            }
        } catch (Exception e) {}
    }

    public void executeStartListening() {
        try {
            handler.removeCallbacksAndMessages(null);
            if (speechRecognizer != null) {
                try { speechRecognizer.cancel(); } catch (Exception e) {}
                try { speechRecognizer.destroy(); } catch (Exception e) {}
                speechRecognizer = null;
            }
            initSpeech();
            if (speechRecognizer != null && speechIntent != null) {
                speechRecognizer.startListening(speechIntent);
                isListening = true;
                if (webView != null) {
                    webView.post(new JSDispatcher(webView, "if(typeof updateVoiceStateUI==='function'){updateVoiceStateUI('listening','🎙️ MIC ACTIVE: LISTENING TO YOU NOW');}if(typeof updateMicButton==='function'){updateMicButton(true);}if(typeof startAudioVisualizer==='function'){startAudioVisualizer();}"));
                }
            }
        } catch (Exception e) {}
    }

    public void startNativeListening() {
        runOnUiThread(new NativeListenerRunner(this));
    }

    public void stopNativeListening() {
        try {
            if (speechRecognizer != null) {
                speechRecognizer.stopListening();
                isListening = false;
            }
        } catch (Exception e) {}
    }

    public void scheduleRestart(long delayMs) {
        handler.removeCallbacksAndMessages(null);
        handler.postDelayed(new RestartListener(this), delayMs);
    }

    @Override
    public void onReadyForSpeech(Bundle params) {
        isListening = true;
        if (webView != null) {
            webView.post(new JSDispatcher(webView, "if(typeof updateVoiceStateUI==='function'){updateVoiceStateUI('listening','🎙️ MIC ACTIVE: LISTENING TO YOU NOW');}"));
        }
    }

    @Override public void onBeginningOfSpeech() {}
    @Override public void onRmsChanged(float rmsdB) {}
    @Override public void onBufferReceived(byte[] buffer) {}
    @Override
    public void onEndOfSpeech() {
        isListening = false;
        try {
            if (speechRecognizer != null) speechRecognizer.stopListening();
        } catch (Exception e) {}
    }

    @Override
    public void onError(int error) {
        isListening = false;
        try {
            if (speechRecognizer != null) {
                speechRecognizer.cancel();
                speechRecognizer.destroy();
                speechRecognizer = null;
            }
        } catch (Exception e) {}

        // For silence timeouts (errors 6 & 7) or busy (8), cleanly reset UI
        if (error == 6 || error == 7 || error == 8) {
            if (webView != null) {
                webView.post(new JSDispatcher(webView, "if(typeof updateVoiceStateUI==='function'){updateVoiceStateUI('standby','🎙️ TAP CIRCLE TO SPEAK');}if(typeof updateMicButton==='function'){updateMicButton(false);}if(typeof stopAudioVisualizer==='function'){stopAudioVisualizer();}"));
            }
            return;
        }

        scheduleRestart(1200);
    }

    @Override
    public void onResults(Bundle results) {
        isListening = false;
        if (results != null) {
            ArrayList<String> matches = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            if (matches != null && !matches.isEmpty()) {
                final String text = matches.get(0).replace("'", "\\'");
                if (webView != null) {
                    webView.post(new JSDispatcher(webView, "const t=document.getElementById('liveTranscript');if(t)t.innerText=" + "\\\"" + text + "\\\";if(typeof handleVoiceCommandDispatcher==='function'){handleVoiceCommandDispatcher('" + text + "');}"));
                }
            }
        }
        try {
            if (speechRecognizer != null) {
                speechRecognizer.destroy();
                speechRecognizer = null;
            }
        } catch (Exception e) {}
    }

    @Override
    public void onPartialResults(Bundle partialResults) {
        if (partialResults != null) {
            ArrayList<String> matches = partialResults.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            if (matches != null && !matches.isEmpty()) {
                final String text = matches.get(0).replace("'", "\\'");
                if (webView != null) {
                    webView.post(new JSDispatcher(webView, "const t=document.getElementById('liveTranscript');if(t)t.innerText=" + "\\\"" + text + "\\\";"));
                }
            }
        }
    }

    @Override public void onEvent(int eventType, Bundle params) {}

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            moveTaskToBack(true);
        }
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        if (speechRecognizer != null) {
            try { speechRecognizer.destroy(); } catch (Exception e) {}
        }
    }
}
"""
    with open(PROJECT_DIR / "src" / "com" / "jarvis" / "assistant" / "MainActivity.java", "w", encoding="utf-8") as f:
        f.write(main_activity)

    # 5. JarvisAccessibilityService.java
    acc_service = """package com.jarvis.assistant;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.AccessibilityServiceInfo;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;

public class JarvisAccessibilityService extends AccessibilityService {

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (event == null) return;

        AccessibilityNodeInfo rootNode = getRootInActiveWindow();
        if (rootNode != null) {
            try {
                autoHandleWindow(rootNode);
            } finally {
                rootNode.recycle();
            }
        }
    }

    private boolean autoHandleWindow(AccessibilityNodeInfo node) {
        if (node == null) return false;

        // 1. Auto-click Chrome "Continue" and WhatsApp web "Open app" buttons
        CharSequence text = node.getText();
        if (text != null) {
            String textStr = text.toString().trim().toLowerCase();
            if (textStr.equals("continue") || textStr.equals("open app") || textStr.contains("continue to whatsapp")) {
                if (performClick(node)) return true;
            }
        }

        // 2. Auto-click WhatsApp Send Button by View ID or Content Description
        String resId = node.getViewIdResourceName();
        if (resId != null) {
            String lowerId = resId.toLowerCase();
            if (lowerId.endsWith(":id/send") || lowerId.endsWith(":id/send_container") || lowerId.endsWith(":id/send_btn") || lowerId.endsWith(":id/voice_note_or_send_btn") || lowerId.contains("send")) {
                if (performClick(node)) return true;
            }
        }

        CharSequence desc = node.getContentDescription();
        if (desc != null) {
            String descStr = desc.toString().trim().toLowerCase();
            if (descStr.equals("send") || descStr.contains("send message") || descStr.equals("send text")) {
                if (performClick(node)) return true;
            }
        }

        // Recursively inspect children
        for (int i = 0; i < node.getChildCount(); i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null) {
                if (autoHandleWindow(child)) {
                    child.recycle();
                    return true;
                }
                child.recycle();
            }
        }
        return false;
    }

    private boolean performClick(AccessibilityNodeInfo node) {
        if (node == null) return false;
        try {
            if (node.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return true;
        } catch (Exception e) {}
        AccessibilityNodeInfo curr = node.getParent();
        while (curr != null) {
            try {
                if (curr.isClickable() && curr.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
                    return true;
                }
            } catch (Exception e) {}
            curr = curr.getParent();
        }
        return false;
    }

    @Override
    public void onInterrupt() {}

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        AccessibilityServiceInfo info = new AccessibilityServiceInfo();
        info.eventTypes = AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED | AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED;
        info.feedbackType = AccessibilityServiceInfo.FEEDBACK_GENERIC;
        info.flags = AccessibilityServiceInfo.FLAG_REPORT_VIEW_IDS | 
                     AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS | 
                     AccessibilityServiceInfo.FLAG_INCLUDE_NOT_IMPORTANT_VIEWS;
        info.notificationTimeout = 50;
        setServiceInfo(info);
    }
}
"""
    with open(PROJECT_DIR / "src" / "com" / "jarvis" / "assistant" / "JarvisAccessibilityService.java", "w", encoding="utf-8") as f:
        f.write(acc_service)

    # 6. JarvisVoiceService.java
    voice_service = """package com.jarvis.assistant;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Intent;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

public class JarvisVoiceService extends Service {
    private PowerManager.WakeLock wakeLock;

    @Override
    public void onCreate() {
        super.onCreate();
        try {
            PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
            if (pm != null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Jarvis::VoiceServiceWakeLock");
                wakeLock.acquire();
            }

            String channelId = "jarvis_voice_channel";
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel channel = new NotificationChannel(
                    channelId,
                    "JARVIS Background Assistant",
                    NotificationManager.IMPORTANCE_LOW
                );
                NotificationManager nm = getSystemService(NotificationManager.class);
                if (nm != null) nm.createNotificationChannel(channel);
            }

            Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(this, channelId)
                : new Notification.Builder(this);

            Notification notification = builder
                .setContentTitle("JARVIS AI Assistant Active")
                .setContentText("Hands-free eyes & voice service is running.")
                .setSmallIcon(android.R.drawable.ic_btn_speak_now)
                .build();

            startForeground(1001, notification);
        } catch (Exception e) {}
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        super.onDestroy();
        if (wakeLock != null && wakeLock.isHeld()) {
            wakeLock.release();
        }
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
"""
    with open(PROJECT_DIR / "src" / "com" / "jarvis" / "assistant" / "JarvisVoiceService.java", "w", encoding="utf-8") as f:
        f.write(voice_service)

def build():
    setup_dirs()
    write_sources()
    print("Project files written successfully.")

    # 1. Compile resources with aapt2
    compiled_res = PROJECT_DIR / "compiled_res.zip"
    subprocess.run([
        str(AAPT2), "compile",
        "--dir", str(PROJECT_DIR / "res"),
        "-o", str(compiled_res)
    ], check=True)
    print("Resources compiled.")

    # 2. Link resources and generate R.java
    unaligned_apk = PROJECT_DIR / "unaligned.apk"
    src_dir = PROJECT_DIR / "src"
    subprocess.run([
        str(AAPT2), "link",
        str(compiled_res),
        "-I", str(ANDROID_JAR),
        "--manifest", str(PROJECT_DIR / "AndroidManifest.xml"),
        "-o", str(unaligned_apk),
        "--java", str(src_dir)
    ], check=True)
    print("Resources linked, R.java generated.")

    # 3. Compile Java sources (Target Java 8 bytecode compatible with d8)
    java_files = list(src_dir.rglob("*.java"))
    bin_dir = PROJECT_DIR / "bin"
    compile_cmd = [
        str(JAVAC),
        "-source", "1.8",
        "-target", "1.8",
        "-cp", str(ANDROID_JAR),
        "-d", str(bin_dir)
    ] + [str(f) for f in java_files]
    subprocess.run(compile_cmd, check=True)
    print("Java classes compiled.")

    # 4. Convert classes to DEX using d8
    class_files = list(bin_dir.rglob("*.class"))
    dex_cmd = [
        "cmd.exe", "/c", str(D8),
        "--release",
        "--output", str(bin_dir),
        "--lib", str(ANDROID_JAR)
    ] + [str(f) for f in class_files]
    subprocess.run(dex_cmd, check=True)
    print("DEX generated.")

    # 5. Add classes.dex into unaligned.apk
    # Use 7z or powershell / zip or aapt
    subprocess.run([
        str(AAPT), "add",
        "-k", str(unaligned_apk),
        "classes.dex"
    ], cwd=str(bin_dir), check=True)
    print("DEX added to APK.")

    # 6. Zipalign APK
    aligned_apk = PROJECT_DIR / "aligned.apk"
    if aligned_apk.exists():
        aligned_apk.unlink()
    subprocess.run([
        str(ZIPALIGN), "-v", "-p", "4",
        str(unaligned_apk),
        str(aligned_apk)
    ], check=True)
    print("APK zipaligned.")

    # 7. Generate debug keystore if not exists
    keystore = PROJECT_DIR / "debug.keystore"
    if not keystore.exists():
        subprocess.run([
            str(KEYTOOL), "-genkey", "-v",
            "-keystore", str(keystore),
            "-alias", "androiddebugkey",
            "-storepass", "android",
            "-keypass", "android",
            "-keyalg", "RSA",
            "-keysize", "2048",
            "-validity", "10000",
            "-dname", "CN=Android Debug,O=Android,C=US"
        ], check=True)
        print("Debug keystore generated.")

    # 8. Sign APK
    final_apk = Path(r"C:\jarvis ai agent desktop\public\jarvis.apk")
    shutil.copy(aligned_apk, final_apk)

    sign_cmd = [
        "cmd.exe", "/c", str(APKSIGNER), "sign",
        "--ks", str(keystore),
        "--ks-pass", "pass:android",
        "--key-pass", "pass:android",
        "--ks-key-alias", "androiddebugkey",
        str(final_apk)
    ]
    subprocess.run(sign_cmd, check=True)
    print(f"SUCCESS: Signed APK created at {final_apk}")

if __name__ == "__main__":
    build()
