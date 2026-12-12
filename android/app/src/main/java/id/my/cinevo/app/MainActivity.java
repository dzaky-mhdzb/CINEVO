package id.my.cinevo.app;

import android.annotation.TargetApi;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.UiModeManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebBackForwardList;
import android.webkit.WebChromeClient;
import android.webkit.WebHistoryItem;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;
import java.net.URISyntaxException;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * CINEVO for Android phones and Android TV: the web app in a WebView (in TV
 * mode on a TV), with what a browser tab can't do. Back (a remote's or a
 * gesture) goes to the page first, video goes full screen, the screen stays
 * on while a video plays, links elsewhere open outside, a crashed page starts
 * again, a newer APK on the server is offered on launch, and a Google
 * sign-in finished in the phone's browser comes back in (`cinevo://google`). (A video pauses
 * by itself when the app is left: the WebView does that.)
 */
public class MainActivity extends Activity {

    private static final Uri BASE = Uri.parse(BuildConfig.BASE_URL);

    /**
     * The oldest WebView the site runs on: the web build targets Chrome 111
     * (Vite's "baseline widely available"); anything older shows a blank page.
     */
    private static final int MIN_WEBVIEW = 111;

    /**
     * Back, asked of the page: TV mode's own handler (it closes what is open,
     * goes back inside the app, and leaves home alone), then an open dialog's
     * Escape. True when the page used it.
     */
    private static final String PAGE_BACK =
            "(function(){"
                    + "var t=document.activeElement||document.body;"
                    + "var e=new KeyboardEvent('keydown',{key:'GoBack',bubbles:true,cancelable:true});"
                    + "t.dispatchEvent(e);"
                    + "if(e.defaultPrevented){return true;}"
                    + "if(document.querySelector('dialog[open],[aria-modal=\"true\"],[role=\"dialog\"][data-state=\"open\"]')){"
                    + "t.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));"
                    + "return true;}"
                    + "return false;})()";
    /** Schemes that never open outside: they would open nothing, or something of ours. */
    private static final List<String> STAY_INSIDE =
            Arrays.asList("about", "blob", "content", "data", "file", "javascript");
    /** A handoff code from the browser: base64url, as the server makes it. */
    private static final Pattern HANDOFF_CODE = Pattern.compile("[A-Za-z0-9_-]{32,128}");

    private FrameLayout root;
    private WebView web;
    private View offline;
    private View fullscreen;
    private WebChromeClient.CustomViewCallback fullscreenCallback;
    private Updater updater;
    private boolean tv;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        tv = isTv(this);

        root = new FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.page));
        setContentView(root);
        if (tv) {
            hideSystemBars(true);
        } else {
            fitSystemBars();
        }

        // A debug build can be inspected from chrome://inspect on the computer.
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        offline = buildOfflineView();
        offline.setVisibility(View.GONE);
        root.addView(offline, match());
        addWebView();
        registerBack();

        Uri handoff = googleHandoff(getIntent());
        if (handoff != null) {
            // Started by the browser's link: the app wasn't running any more.
            web.loadUrl(handoff.toString());
        } else if (savedInstanceState == null || web.restoreState(savedInstanceState) == null) {
            web.loadUrl(BASE.toString());
        }

        updater = new Updater(this);
        if (!warnOldWebView()) {
            updater.check();
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        Uri handoff = googleHandoff(intent);
        if (handoff != null) {
            if (fullscreen != null) {
                new Chrome().onHideCustomView();
            }
            web.loadUrl(handoff.toString());
        }
    }

    /**
     * The page that signs the WebView in for a `cinevo://google?code=…` link
     * from the browser, or null for any other launch. The WebView adds the
     * verifier it kept when "Continue with Google" was tapped.
     */
    private static Uri googleHandoff(Intent intent) {
        Uri data = intent == null ? null : intent.getData();
        if (data == null || !Intent.ACTION_VIEW.equals(intent.getAction())
                || !"cinevo".equalsIgnoreCase(data.getScheme())
                || !"google".equalsIgnoreCase(data.getHost())) {
            return null;
        }
        String code = data.getQueryParameter("code");
        if (code == null || !HANDOFF_CODE.matcher(code).matches()) {
            return null;
        }
        return BASE.buildUpon()
                .appendEncodedPath("auth/google/app/finish")
                .appendQueryParameter("code", code)
                .build();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        // A system dialog (the installer) can bring the bars back.
        if (hasFocus && (tv || fullscreen != null)) {
            hideSystemBars(true);
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        web.saveState(outState);
    }

    @Override
    protected void onPause() {
        super.onPause();
        // A power-off right after signing in must not lose the session.
        CookieManager.getInstance().flush();
    }
    @Override
    protected void onDestroy() {
        updater.close();
        web.destroy();
        super.onDestroy();
    }

    // ---- WebView -------------------------------------------------------

    /** The page, under the offline notice. */
    private void addWebView() {
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.page));
        root.addView(web, 0, match());
        configureWebView();
    }

    /**
     * A fresh page in place of one whose renderer is gone (it crashed, or a
     * TV box stopped it for memory mid-film), at home: the page it was on may
     * be what ran out.
     */
    private void restartWebView() {
        if (fullscreen != null) {
            root.removeView(fullscreen);
            fullscreen = null;
            fullscreenCallback = null;
            if (!tv) {
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
                hideSystemBars(false);
            }
        }
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        root.removeView(web);
        web.destroy();
        addWebView();
        web.loadUrl(BASE.toString());
    }

    private void configureWebView() {
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        // The web app reads this: "Android TV" turns TV mode on, and
        // "CinevoApp" hides what the app can't do (install), and a version
        // from 1.1.0 signs in with Google through the browser.
        settings.setUserAgentString(settings.getUserAgentString()
                + " CinevoApp/" + BuildConfig.VERSION_NAME + (tv ? " (Android TV)" : ""));
        CookieManager.getInstance().setAcceptCookie(true);

        web.addJavascriptInterface(new Bridge(), "CinevoAndroid");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        web.setDownloadListener((url, userAgent, disposition, mimeType, length) ->
                openOutside(Uri.parse(url)));
        web.requestFocus();
    }

    /** Pages of this server stay in the app; everything else opens outside. */
    private static boolean ours(Uri uri) {
        return BASE.getScheme().equalsIgnoreCase(uri.getScheme())
                && BASE.getHost().equalsIgnoreCase(uri.getHost())
                && port(BASE) == port(uri);
    }

    /** A URI's port, the scheme's default when it names none. */
    private static int port(Uri uri) {
        if (uri.getPort() != -1) {
            return uri.getPort();
        }
        if ("https".equalsIgnoreCase(uri.getScheme())) {
            return 443;
        }
        return "http".equalsIgnoreCase(uri.getScheme()) ? 80 : -1;
    }

    private void openOutside(Uri uri) {
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        if (STAY_INSIDE.contains(scheme)) {
            return;
        }
        Intent intent;
        try {
            if ("intent".equals(scheme)) {
                // A page can name any app here: open only what a browser would.
                intent = Intent.parseUri(uri.toString(), Intent.URI_INTENT_SCHEME);
                intent.setComponent(null);
                intent.setSelector(null);
            } else {
                intent = new Intent(Intent.ACTION_VIEW, uri);
            }
            // As from a browser: only an app that takes links opens one.
            intent.addCategory(Intent.CATEGORY_BROWSABLE);
            startActivity(intent);
        } catch (RuntimeException | URISyntaxException e) {
            Toast.makeText(this, R.string.no_app, Toast.LENGTH_SHORT).show();
        }
    }

    private class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (ours(uri)) {
                return false;
            }
            // A frame (the trailer) only gets here for a link to an app, and
            // opens it only when tapped, as in a browser.
            if (request.isForMainFrame() || request.hasGesture()) {
                openOutside(uri);
            }
            return true;
        }

        @Override
        public void onPageStarted(WebView view, String url, Bitmap favicon) {
            offline.setVisibility(View.GONE);
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) {
                if (BuildConfig.DEBUG) {
                    Log.w("Cinevo", "main frame failed: " + error.getErrorCode() + " "
                            + error.getDescription() + " " + request.getUrl());
                }
                offline.setVisibility(View.VISIBLE);
                offline.findViewById(android.R.id.button1).requestFocus();
            }
        }

        // Unhandled, the system would close the whole app with its renderer.
        @TargetApi(26)
        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            if (view == web) {
                restartWebView();
            }
            return true;
        }
    }

    private class Chrome extends WebChromeClient {
        @Override
        public void onShowCustomView(View view, CustomViewCallback callback) {
            if (fullscreen != null) {
                callback.onCustomViewHidden();
                return;
            }
            fullscreen = view;
            fullscreenCallback = callback;
            root.addView(view, match());
            web.setVisibility(View.INVISIBLE);
            if (!tv) {
                // A film fills a phone on its side; turning it back is the
                // phone's own sensor, either way round.
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                hideSystemBars(true);
            }
        }

        @Override
        public void onHideCustomView() {
            if (fullscreen == null) {
                return;
            }
            root.removeView(fullscreen);
            fullscreen = null;
            web.setVisibility(View.VISIBLE);
            if (!tv) {
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
                hideSystemBars(false);
            }
            fullscreenCallback.onCustomViewHidden();
            fullscreenCallback = null;
            web.requestFocus();
        }

        // No grey play button over a video before its first frame.
        @Override
        public Bitmap getDefaultVideoPoster() {
            return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888);
        }
    }

    /** What the page may ask of the app, as `window.CinevoAndroid`. */
    private class Bridge {
        /** The player says whether a video is playing: keep the screen on while it is. */
        @JavascriptInterface
        public void keepAwake(boolean on) {
            runOnUiThread(() -> {
                if (on) {
                    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                } else {
                    getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
            });
        }

        /**
         * Opens a link of this server in the device's browser, for an app
         * that can't sign in with Google itself: an approval page (`/link`)
         * the browser is already signed in to, or Google's sign-in, which
         * comes back as `cinevo://google`.
         */
        @JavascriptInterface
        public void openInBrowser(String url) {
            // A plain link only: android.net.Uri and a browser read a user
            // name or a backslash in a URL differently.
            if (url == null || url.indexOf('\\') >= 0) {
                return;
            }
            Uri uri = Uri.parse(url);
            if (uri.getEncodedUserInfo() != null || !ours(uri)) {
                return;
            }
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE));
                } catch (RuntimeException e) {
                    Toast.makeText(MainActivity.this, R.string.no_app, Toast.LENGTH_SHORT).show();
                }
            });
        }
    }

    // ---- Back ----------------------------------------------------------

    private void registerBack() {
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::goBack);
        }
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        // Before Android 13 the remote's Back arrives as a key: once, on release.
        if (Build.VERSION.SDK_INT < 33 && event.getKeyCode() == KeyEvent.KEYCODE_BACK) {
            if (event.getAction() == KeyEvent.ACTION_UP && !event.isCanceled()) {
                goBack();
            }
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    private void goBack() {
        if (fullscreen != null) {
            new Chrome().onHideCustomView();
            return;
        }
        if (offline.getVisibility() == View.VISIBLE) {
            moveTaskToBack(true);
            return;
        }
        web.evaluateJavascript(PAGE_BACK, used -> {
            if ("true".equals(used)) {
                return;
            }
            String path = pathOf(web.getUrl());
            // Home, or signed out with no sign-in page to go back to (back from
            // there only lands on a page that sends a signed-out visitor to
            // sign in again): back to the launcher, keeping the app's place.
            boolean home = path.isEmpty() || "/".equals(path)
                    || (signedOut(path) && !signedOut(previousPath()));
            if (home) {
                moveTaskToBack(true);
            } else if (web.canGoBack()) {
                web.goBack();
            } else {
                web.loadUrl(BASE.toString());
            }
        });
    }

    private static String pathOf(String url) {
        String path = url == null ? null : Uri.parse(url).getPath();
        return path == null ? "" : path;
    }

    /** The sign-in pages (password, QR code, sign-up, ...). */
    private static boolean signedOut(String path) {
        return path.startsWith("/auth/");
    }

    /** The path Back goes to, or "" with nothing before this page. */
    private String previousPath() {
        WebBackForwardList history = web.copyBackForwardList();
        int index = history.getCurrentIndex();
        WebHistoryItem item = index > 0 ? history.getItemAtIndex(index - 1) : null;
        return item == null ? "" : pathOf(item.getUrl());
    }

    // ---- Screen --------------------------------------------------------

    static boolean isTv(Context context) {
        UiModeManager modes = (UiModeManager) context.getSystemService(UI_MODE_SERVICE);
        return (modes != null && modes.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION)
                || context.getPackageManager().hasSystemFeature(PackageManager.FEATURE_LEANBACK);
    }

    /**
     * A phone: Android 15+ draws apps under the status and navigation bars, so
     * the page is padded clear of them (the header and the tab bar stay in
     * view), and of the keyboard, so a field being typed in stays in view.
     */
    private void fitSystemBars() {
        if (Build.VERSION.SDK_INT < 30) {
            root.setFitsSystemWindows(true);
            return;
        }
        getWindow().setDecorFitsSystemWindows(false);
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            Insets bars = insets.getInsets(WindowInsets.Type.systemBars()
                    | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return WindowInsets.CONSUMED;
        });
    }

    /** Full screen: a TV (some boxes show a phone's bars), or a film on a phone. */
    @SuppressWarnings("deprecation")
    private void hideSystemBars(boolean hide) {
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller == null) {
                return;
            }
            if (hide) {
                controller.hide(WindowInsets.Type.systemBars());
                controller.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            } else {
                controller.show(WindowInsets.Type.systemBars());
            }
            return;
        }
        getWindow().getDecorView().setSystemUiVisibility(hide
                ? View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                : View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }

    private static FrameLayout.LayoutParams match() {
        return new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
    }

    // ---- Offline -------------------------------------------------------

    private View buildOfflineView() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setBackgroundColor(getColor(R.color.page));
        int pad = dp(48);
        box.setPadding(pad, pad, pad, pad);

        TextView title = new TextView(this);
        title.setText(R.string.offline_title);
        title.setTextSize(tv ? 28 : 22);
        title.setTextColor(0xFFFFFFFF);
        title.setGravity(Gravity.CENTER);
        box.addView(title);

        TextView body = new TextView(this);
        body.setText(R.string.offline_body);
        body.setTextSize(tv ? 20 : 16);
        body.setTextColor(0xB3FFFFFF);
        body.setGravity(Gravity.CENTER);
        body.setPadding(0, dp(12), 0, dp(24));
        box.addView(body);

        Button retry = new Button(this);
        retry.setId(android.R.id.button1);
        retry.setText(R.string.retry);
        retry.setOnClickListener(v -> {
            offline.setVisibility(View.GONE);
            String url = web.getUrl();
            if (url == null || url.startsWith("about:")) {
                web.loadUrl(BASE.toString());
            } else {
                web.reload();
            }
        });
        box.addView(retry, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        return box;
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    // ---- WebView version -------------------------------------------------

    /** On a WebView too old for the site, say what to update. True when it warned. */
    private boolean warnOldWebView() {
        if (Build.VERSION.SDK_INT < 26) {
            return false;
        }
        PackageInfo info = WebView.getCurrentWebViewPackage();
        if (info == null || info.versionName == null) {
            return false;
        }
        int major;
        try {
            major = Integer.parseInt(info.versionName.split("\\.")[0]);
        } catch (NumberFormatException e) {
            return false;
        }
        if (major >= MIN_WEBVIEW) {
            return false;
        }
        new AlertDialog.Builder(this)
                .setTitle(R.string.webview_old_title)
                .setMessage(getString(R.string.webview_old_body, major))
                .setPositiveButton(R.string.ok, null)
                .show();
        return true;
    }
}
