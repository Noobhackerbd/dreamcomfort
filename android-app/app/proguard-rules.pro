# The admin page talks to the app through this bridge (window.DCApp).
-keepclassmembers class com.dreamcomfort.admin.MainActivity$Bridge { @android.webkit.JavascriptInterface <methods>; }

-keepclassmembers class com.dreamcomfort.admin.call.CallerOverlay$Bridge { @android.webkit.JavascriptInterface <methods>; }
