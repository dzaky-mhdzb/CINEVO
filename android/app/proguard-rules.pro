# The page calls these through `window.CinevoAndroid`: keep them by name.
-keepclassmembers class id.my.cinevo.app.MainActivity$Bridge {
    @android.webkit.JavascriptInterface <methods>;
}
