package app.rim.music

import android.Manifest
import android.app.Activity
import android.content.ContentUris
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.webkit.WebView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors

/** Origin-scoped Android MediaStore bridge; never uses addJavascriptInterface. */
class RimMusicBridge(private val activity: Activity) : AutoCloseable {
    companion object {
        private const val REQUEST_AUDIO_PERMISSION = 7412
        private const val MAX_TRACKS = 50_000
    }

    private val worker = Executors.newSingleThreadExecutor()

    fun attach(webView: WebView, trustedOrigin: Uri) {
        require(trustedOrigin.scheme == "https" && !trustedOrigin.host.isNullOrBlank()) {
            "RIM native bridge requires a trusted HTTPS origin."
        }
        check(WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            "This Android System WebView does not support origin-scoped WebMessageListener."
        }
        val originRule = buildString {
            append("https://")
            append(trustedOrigin.host)
            if (trustedOrigin.port != -1) append(":").append(trustedOrigin.port)
        }
        WebViewCompat.addWebMessageListener(webView, "RIMNativeMusic", setOf(originRule)) {
                _, message: WebMessageCompat, sourceOrigin: Uri, isMainFrame: Boolean, replyProxy: JavaScriptReplyProxy ->
            if (!isMainFrame || !sameOrigin(sourceOrigin, trustedOrigin)) return@addWebMessageListener
            handleMessage(message.data ?: "", replyProxy)
        }
    }

    private fun sameOrigin(left: Uri, right: Uri): Boolean =
        left.scheme.equals(right.scheme, true) &&
            left.host.equals(right.host, true) &&
            effectivePort(left) == effectivePort(right)

    private fun effectivePort(uri: Uri): Int = when {
        uri.port != -1 -> uri.port
        uri.scheme.equals("https", true) -> 443
        uri.scheme.equals("http", true) -> 80
        else -> -1
    }

    private fun requiredPermission(): String =
        if (Build.VERSION.SDK_INT >= 33) Manifest.permission.READ_MEDIA_AUDIO
        else Manifest.permission.READ_EXTERNAL_STORAGE

    private fun hasAudioPermission(): Boolean =
        activity.checkSelfPermission(requiredPermission()) == PackageManager.PERMISSION_GRANTED

    private fun handleMessage(raw: String, replyProxy: JavaScriptReplyProxy) {
        val request = try { JSONObject(raw) } catch (_: Exception) { return }
        val id = request.optString("id")
        when (request.optString("method")) {
            "hasAudioPermission" -> respond(replyProxy, id, JSONObject().put("granted", hasAudioPermission()))
            "requestAudioPermission" -> {
                if (hasAudioPermission()) respond(replyProxy, id, JSONObject().put("granted", true))
                else activity.runOnUiThread {
                    activity.requestPermissions(arrayOf(requiredPermission()), REQUEST_AUDIO_PERMISSION)
                    respond(replyProxy, id, JSONObject().put("requested", true))
                }
            }
            "listAudio" -> worker.execute {
                val result = try { queryAudio() } catch (_: SecurityException) {
                    JSONObject().put("permissionRequired", true).put("tracks", JSONArray())
                } catch (_: Exception) {
                    JSONObject().put("permissionRequired", false).put("tracks", JSONArray()).put("error", "media_store_query_failed")
                }
                respond(replyProxy, id, result)
            }
            else -> respondError(replyProxy, id, "unsupported_method")
        }
    }

    private fun queryAudio(): JSONObject {
        if (!hasAudioPermission()) return JSONObject().put("permissionRequired", true).put("tracks", JSONArray())
        val columns = mutableListOf(
            MediaStore.Audio.Media._ID, MediaStore.Audio.Media.DISPLAY_NAME,
            MediaStore.Audio.Media.TITLE, MediaStore.Audio.Media.ARTIST,
            MediaStore.Audio.Media.ALBUM, MediaStore.Audio.Media.DURATION,
            MediaStore.Audio.Media.SIZE, MediaStore.Audio.Media.MIME_TYPE,
            MediaStore.Audio.Media.DATE_ADDED
        )
        if (Build.VERSION.SDK_INT >= 29) columns.add(MediaStore.Audio.Media.RELATIVE_PATH)
        val tracks = JSONArray()
        var truncated = false
        activity.contentResolver.query(
            MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, columns.toTypedArray(),
            null, null, MediaStore.Audio.Media.TITLE + " COLLATE NOCASE ASC"
        )?.use { cursor ->
            val idColumn = cursor.getColumnIndex(MediaStore.Audio.Media._ID)
            while (cursor.moveToNext()) {
                if (tracks.length() >= MAX_TRACKS) { truncated = true; break }
                if (idColumn < 0) continue
                val id = cursor.getLong(idColumn)
                val uri = ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, id)
                val row = JSONObject()
                    .put("id", id.toString()).put("uri", uri.toString())
                    .put("displayName", value(cursor, MediaStore.Audio.Media.DISPLAY_NAME))
                    .put("title", value(cursor, MediaStore.Audio.Media.TITLE))
                    .put("artist", value(cursor, MediaStore.Audio.Media.ARTIST))
                    .put("album", value(cursor, MediaStore.Audio.Media.ALBUM))
                    .put("duration", number(cursor, MediaStore.Audio.Media.DURATION))
                    .put("size", number(cursor, MediaStore.Audio.Media.SIZE))
                    .put("mimeType", value(cursor, MediaStore.Audio.Media.MIME_TYPE))
                    .put("dateAdded", number(cursor, MediaStore.Audio.Media.DATE_ADDED))
                if (Build.VERSION.SDK_INT >= 29) row.put("relativePath", value(cursor, MediaStore.Audio.Media.RELATIVE_PATH))
                tracks.put(row)
            }
        }
        return JSONObject().put("permissionRequired", false).put("truncated", truncated).put("tracks", tracks)
    }

    private fun value(cursor: android.database.Cursor, column: String): String? {
        val index = cursor.getColumnIndex(column)
        return if (index >= 0 && !cursor.isNull(index)) cursor.getString(index) else null
    }

    private fun number(cursor: android.database.Cursor, column: String): Long {
        val index = cursor.getColumnIndex(column)
        return if (index >= 0 && !cursor.isNull(index)) cursor.getLong(index) else 0L
    }

    private fun respond(proxy: JavaScriptReplyProxy, id: String, result: JSONObject) {
        proxy.postMessage(JSONObject().put("id", id).put("ok", true).put("result", result).toString())
    }

    private fun respondError(proxy: JavaScriptReplyProxy, id: String, error: String) {
        proxy.postMessage(JSONObject().put("id", id).put("ok", false).put("error", error).toString())
    }

    override fun close() { worker.shutdownNow() }
}
