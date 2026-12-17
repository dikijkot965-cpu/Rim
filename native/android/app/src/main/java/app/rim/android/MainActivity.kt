package app.rim.android

import android.app.Activity
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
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

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val rimUri = Uri.parse(BuildConfig.RIM_BASE_URL)
        require(rimUri.scheme == "https" && !rimUri.host.isNullOrBlank()) {
            "RIM_BASE_URL must be an HTTPS URL."
        }

        window.statusBarColor = Color.rgb(18, 13, 25)
        window.navigationBarColor = Color.rgb(18, 13, 25)
        webView = WebView(this).apply {
            setBackgroundColor(Color.rgb(18, 13, 25))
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
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        musicBridge = RimMusicBridge(this)
        musicBridge.attach(webView, rimUri)

        webView.webChromeClient = WebChromeClient()
        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val uri = request.url
                if (uri.scheme.equals("https", true)) return false
                if (uri.scheme.equals("mailto", true) || uri.scheme.equals("tel", true)) {
                    return try { startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW, uri)); true }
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
        if (savedInstanceState == null) webView.loadUrl(BuildConfig.RIM_BASE_URL)
        else webView.restoreState(savedInstanceState)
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
