package app.rim.music

import android.Manifest
import android.app.Activity
import android.content.ContentUris
import android.content.pm.PackageManager
import android.os.Build
import android.provider.MediaStore
import android.webkit.JavascriptInterface
import org.json.JSONArray
import org.json.JSONObject

/**
 * Minimal Android MediaStore bridge for the RIM WebView host.
 * Inject only into the first-party RIM origin.
 */
class RimMusicBridge(private val activity: Activity) {
    companion object { private const val REQUEST_AUDIO_PERMISSION = 7412 }

    private fun requiredPermission(): String =
        if (Build.VERSION.SDK_INT >= 33) Manifest.permission.READ_MEDIA_AUDIO
        else Manifest.permission.READ_EXTERNAL_STORAGE

    @JavascriptInterface
    fun hasAudioPermission(): Boolean =
        activity.checkSelfPermission(requiredPermission()) == PackageManager.PERMISSION_GRANTED

    @JavascriptInterface
    fun requestAudioPermission(): String {
        if (hasAudioPermission()) return JSONObject().put("granted", true).toString()
        activity.runOnUiThread {
            activity.requestPermissions(arrayOf(requiredPermission()), REQUEST_AUDIO_PERMISSION)
        }
        return JSONObject().put("requested", true).toString()
    }

    @JavascriptInterface
    fun listAudio(): String {
        if (!hasAudioPermission()) {
            return JSONObject().put("permissionRequired", true).put("tracks", JSONArray()).toString()
        }
        val columns = mutableListOf(
            MediaStore.Audio.Media._ID,
            MediaStore.Audio.Media.DISPLAY_NAME,
            MediaStore.Audio.Media.TITLE,
            MediaStore.Audio.Media.ARTIST,
            MediaStore.Audio.Media.ALBUM,
            MediaStore.Audio.Media.DURATION,
            MediaStore.Audio.Media.SIZE,
            MediaStore.Audio.Media.MIME_TYPE,
            MediaStore.Audio.Media.DATE_ADDED
        )
        if (Build.VERSION.SDK_INT >= 29) columns.add(MediaStore.Audio.Media.RELATIVE_PATH)
        val tracks = JSONArray()
        try {
            activity.contentResolver.query(
                MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                columns.toTypedArray(),
                null,
                null,
                MediaStore.Audio.Media.TITLE + " COLLATE NOCASE ASC"
            )?.use { cursor ->
                val idColumn = cursor.getColumnIndex(MediaStore.Audio.Media._ID)
                while (cursor.moveToNext()) {
                    if (idColumn < 0) continue
                    val id = cursor.getLong(idColumn)
                    val uri = ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, id)
                    val row = JSONObject()
                        .put("id", id.toString())
                        .put("uri", uri.toString())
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
        } catch (_: Exception) {
            return JSONObject().put("permissionRequired", false).put("tracks", JSONArray()).put("error", "media_store_query_failed").toString()
        }
        return JSONObject().put("permissionRequired", false).put("tracks", tracks).toString()
    }

    private fun value(cursor: android.database.Cursor, column: String): String? {
        val index = cursor.getColumnIndex(column)
        return if (index >= 0 && !cursor.isNull(index)) cursor.getString(index) else null
    }

    private fun number(cursor: android.database.Cursor, column: String): Long {
        val index = cursor.getColumnIndex(column)
        return if (index >= 0 && !cursor.isNull(index)) cursor.getLong(index) else 0L
    }
}
