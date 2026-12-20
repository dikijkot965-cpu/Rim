package app.rim.android

import android.app.Activity
import android.graphics.Color
import android.net.Uri
import android.content.Intent
import android.util.Log
import android.os.Bundle
import android.os.Build
import android.view.View
import android.view.WindowInsetsController
import android.webkit.JavascriptInterface
import android.webkit.SslErrorHandler
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.net.http.SslError
import android.widget.FrameLayout
import app.rim.music.RimMusicBridge

class MainActivity : Activity() {
    private lateinit var webView: WebView
    private lateinit var musicBridge: RimMusicBridge
    private lateinit var trustedUri: Uri

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        trustedUri = Uri.parse(BuildConfig.RIM_BASE_URL)
        require(trustedUri.scheme == "https" && !trustedUri.host.isNullOrBlank()) {
            "RIM_BASE_URL must be an HTTPS URL."
        }

        applySystemBars(Color.rgb(23, 19, 14), lightBackground = false)
        webView = WebView(this).apply {
            setBackgroundColor(Color.rgb(23, 19, 14))
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                allowFileAccess = false
                allowContentAccess = true
                allowFileAccessFromFileURLs = false
                allowUniversalAccessFromFileURLs = false
                javaScriptCanOpenWindowsAutomatically = false
                setSupportMultipleWindows(false)
                mediaPlaybackRequiresUserGesture = true
                mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW
                safeBrowsingEnabled = true
            }
        }
        webView.addJavascriptInterface(RimSystemBarsBridge(), "RIMNativeTheme")
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        musicBridge = RimMusicBridge(this)
        try {
            musicBridge.attach(webView, trustedUri)
        } catch (error: Exception) {
            Log.e("RIM", "Origin-scoped MediaStore bridge is unavailable", error)
            musicBridge.close()
        }

        webView.webChromeClient = WebChromeClient()
        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val uri = request.url
                if (isTrustedOrigin(uri)) return false
                if (uri.scheme.equals("https", true) || uri.scheme.equals("mailto", true) || uri.scheme.equals("tel", true)) {
                    return try { startActivity(Intent(Intent.ACTION_VIEW, uri)); true }
                    catch (_: Exception) { true }
                }
                return true
            }

            override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
                handler.cancel()
            }
        }
        setContentView(FrameLayout(this).apply {
            addView(webView, FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            ))
        })
        val restored = if (savedInstanceState != null) webView.restoreState(savedInstanceState) else null
        if (restored == null || webView.url?.let { isTrustedOrigin(Uri.parse(it)) } != true) {
            webView.loadUrl(BuildConfig.RIM_BASE_URL)
        }
    }

    private inner class RimSystemBarsBridge {
        @JavascriptInterface
        fun setSystemBars(colorHex: String, lightBackground: Boolean) {
            val color = try { Color.parseColor(colorHex) } catch (_: IllegalArgumentException) { return }
            runOnUiThread { applySystemBars(color, lightBackground) }
        }
    }

    private fun applySystemBars(color: Int, lightBackground: Boolean) {
        // Android 15 enforces edge-to-edge for targetSdk 35. The navigation bar
        // is transparent there, so the decor/window background must match the
        // active RIM theme or the exposed system-bar strip falls back to the
        // manifest's default (light) window background.
        window.decorView.setBackgroundColor(color)
        window.statusBarColor = color
        window.navigationBarColor = if (Build.VERSION.SDK_INT >= 35) Color.TRANSPARENT else color
        if (Build.VERSION.SDK_INT >= 28) window.navigationBarDividerColor = color
        if (Build.VERSION.SDK_INT >= 29) {
            window.isNavigationBarContrastEnforced = false
            window.isStatusBarContrastEnforced = false
        }
        val lightBarFlags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
        if (Build.VERSION.SDK_INT >= 30) {
            val appearanceMask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
            val appearance = if (lightBackground) appearanceMask else 0
            window.insetsController?.setSystemBarsAppearance(appearance, appearanceMask)
        } else {
            val currentFlags = window.decorView.systemUiVisibility
            window.decorView.systemUiVisibility = if (lightBackground) currentFlags or lightBarFlags else currentFlags and lightBarFlags.inv()
        }
        if (::webView.isInitialized) webView.setBackgroundColor(color)
    }

    private fun isTrustedOrigin(uri: Uri): Boolean =
        uri.scheme.equals(trustedUri.scheme, true) &&
            uri.host.equals(trustedUri.host, true) &&
            effectivePort(uri) == effectivePort(trustedUri)

    private fun effectivePort(uri: Uri): Int = when {
        uri.port != -1 -> uri.port
        uri.scheme.equals("https", true) -> 443
        uri.scheme.equals("http", true) -> 80
        else -> -1
    }

    override fun onSaveInstanceState(outState: Bundle) {
        webView.saveState(outState)
        super.onSaveInstanceState(outState)
    }

    @Deprecated("Deprecated in Android 13; retained for API 26 compatibility.")
    override fun onBackPressed() {
        if (::webView.isInitialized && webView.canGoBack()) webView.goBack()
        else super.onBackPressed()
    }

    override fun onDestroy() {
        if (::musicBridge.isInitialized) musicBridge.close()
        if (::webView.isInitialized) {
            webView.stopLoading()
            webView.loadUrl("about:blank")
            webView.removeAllViews()
            webView.destroy()
        }
        super.onDestroy()
    }
}
