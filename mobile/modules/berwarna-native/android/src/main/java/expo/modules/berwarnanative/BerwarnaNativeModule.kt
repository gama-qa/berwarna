package expo.modules.berwarnanative

import android.app.ActivityManager
import android.content.ComponentCallbacks2
import android.content.Context
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorSpace
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import android.os.Build
import android.os.StatFs
import android.util.Base64
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

private class DecodeException(message: String) : CodedException("ERR_DECODE", message, null)
private class FileException(message: String) : CodedException("ERR_FILE", message, null)
private class DownloadBusyException : CodedException("ERR_DOWNLOAD_BUSY", "A download with this id is already running", null)

/**
 * Native helpers for Berwarna's on-device AI:
 *  - resumable, streamed model downloads into app-private storage (HTTP Range, temp ".part" files)
 *  - importing model files the user already has on the phone (a content:// URI from the system file
 *    picker), hashed with SHA-256 while copying so a multi-GB file is read only once
 *  - SHA-256 of large files without loading them into memory
 *  - storage, RAM and CPU information
 *  - memory-pressure events
 *  - decoding a captured photo into sRGB pixels (EXIF orientation applied, alpha on white) for the
 *    TypeScript Color Engine.
 *
 * Everything here runs off the JS thread: downloads on a dedicated executor, the rest in coroutines.
 */
class BerwarnaNativeModule : Module() {
  private val cancelFlags = ConcurrentHashMap<String, AtomicBoolean>()
  private val downloadExecutor = Executors.newCachedThreadPool()
  private var memoryCallbacks: ComponentCallbacks2? = null

  private val context: Context
    get() = appContext.reactContext ?: throw FileException("React context is not available")

  override fun definition() = ModuleDefinition {
    Name("BerwarnaNative")

    Events("onDownloadProgress", "onDownloadFinished", "onDownloadFailed", "onMemoryPressure")

    OnCreate {
      val callbacks = object : ComponentCallbacks2 {
        override fun onTrimMemory(level: Int) {
          // Only forward levels that mean the system is actually short on memory. UI_HIDDEN (app
          // briefly hidden, e.g. while the system file picker is open) and BACKGROUND are not
          // pressure: the model weights are mmap'ed from file, so the kernel can reclaim those pages
          // on its own, and releasing the model here would cost a 5-20 s reload on the next scan.
          @Suppress("DEPRECATION")
          val pressure = level == ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW ||
            level == ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL ||
            level >= ComponentCallbacks2.TRIM_MEMORY_MODERATE
          if (pressure) {
            sendEvent("onMemoryPressure", mapOf("level" to level))
          }
        }

        override fun onConfigurationChanged(newConfig: Configuration) = Unit

        @Deprecated("Deprecated in Java")
        override fun onLowMemory() {
          sendEvent("onMemoryPressure", mapOf("level" to 80))
        }
      }
      appContext.reactContext?.applicationContext?.registerComponentCallbacks(callbacks)
      memoryCallbacks = callbacks
    }

    OnDestroy {
      memoryCallbacks?.let { appContext.reactContext?.applicationContext?.unregisterComponentCallbacks(it) }
      cancelFlags.values.forEach { it.set(true) }
      downloadExecutor.shutdownNow()
    }

    /** App-private directory for model files (removed when the app is uninstalled). */
    Function("getModelDirectory") {
      val dir = File(context.filesDir, "models")
      if (!dir.exists()) dir.mkdirs()
      dir.absolutePath
    }

    /** Saved-object thumbnails ("Koleksi"). Separate from models/, so removing the AI never touches them. */
    Function("getObjectsDirectory") {
      val dir = File(context.filesDir, "objects")
      if (!dir.exists()) dir.mkdirs()
      dir.absolutePath
    }

    Function("getStorageInfo") {
      val stat = StatFs(context.filesDir.absolutePath)
      mapOf("freeBytes" to stat.availableBytes.toDouble(), "totalBytes" to stat.totalBytes.toDouble())
    }

    Function("getDeviceInfo") {
      val activityManager = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
      val memory = ActivityManager.MemoryInfo()
      activityManager.getMemoryInfo(memory)
      mapOf(
        "totalMemoryBytes" to memory.totalMem.toDouble(),
        "availableMemoryBytes" to memory.availMem.toDouble(),
        "lowMemory" to memory.lowMemory,
        "isLowRamDevice" to activityManager.isLowRamDevice,
        "cpuCores" to Runtime.getRuntime().availableProcessors(),
        "abis" to Build.SUPPORTED_ABIS.toList(),
        "model" to "${Build.MANUFACTURER} ${Build.MODEL}",
        "sdkInt" to Build.VERSION.SDK_INT,
      )
    }

    /** Size in bytes, or -1 when the file does not exist. */
    Function("getFileSize") { path: String ->
      val file = File(path)
      if (file.isFile) file.length().toDouble() else -1.0
    }

    Function("deleteFile") { path: String ->
      val file = File(path)
      !file.exists() || file.delete()
    }

    /**
     * Atomic rename inside one directory (used to promote a verified ".part" file). Between
     * directories it copies, so a file from cache/ gets normal app-file ownership in files/.
     */
    Function("moveFile") { from: String, to: String ->
      val source = File(from)
      val target = File(to)
      if (!source.isFile) throw FileException("Source file does not exist")
      if (target.exists() && !target.delete()) throw FileException("Could not replace target file")
      if (source.parentFile?.canonicalPath != target.parentFile?.canonicalPath || !source.renameTo(target)) {
        try {
          source.copyTo(target)
          source.delete()
        } catch (e: Exception) {
          target.delete()
          throw FileException("Could not move file")
        }
      }
      true
    }

    AsyncFunction("sha256File") Coroutine { path: String ->
      withContext(Dispatchers.IO) {
        val file = File(path)
        if (!file.isFile) throw FileException("File does not exist")
        val digest = MessageDigest.getInstance("SHA-256")
        FileInputStream(file).use { input ->
          val buffer = ByteArray(1 shl 20)
          while (true) {
            val read = input.read(buffer)
            if (read < 0) break
            digest.update(buffer, 0, read)
          }
        }
        digest.digest().joinToString("") { "%02x".format(it) }
      }
    }

    /**
     * Starts (or resumes) a download into [partPath]. Bytes already in the part file are kept and
     * requested again with an HTTP Range header. Progress/finish/failure arrive as events.
     */
    Function("startDownload") { id: String, url: String, partPath: String, expectedBytes: Double ->
      val flag = AtomicBoolean(false)
      if (cancelFlags.putIfAbsent(id, flag) != null) throw DownloadBusyException()
      downloadExecutor.execute {
        try {
          runDownload(id, url, File(partPath), expectedBytes.toLong(), flag)
        } finally {
          cancelFlags.remove(id, flag)
        }
      }
      true
    }

    /** Stops a running download. The part file stays on disk so it can be resumed. */
    Function("cancelDownload") { id: String ->
      cancelFlags[id]?.set(true)
      true
    }

    Function("isDownloading") { id: String -> cancelFlags.containsKey(id) }

    /** Names of the regular files directly inside [path] (empty when it does not exist). */
    Function("listFiles") { path: String ->
      File(path).listFiles()?.filter { it.isFile }?.map { it.name } ?: emptyList()
    }

    /**
     * Copies a file the user picked (content:// or file:// URI) into [partPath], replacing any
     * partial data. Uses the same progress/finish/failure events as downloads; the finish event also
     * carries the SHA-256 computed while copying. Cancel with cancelDownload(id).
     */
    Function("startImport") { id: String, sourceUri: String, partPath: String, expectedBytes: Double ->
      val flag = AtomicBoolean(false)
      if (cancelFlags.putIfAbsent(id, flag) != null) throw DownloadBusyException()
      downloadExecutor.execute {
        try {
          runImport(id, sourceUri, File(partPath), expectedBytes.toLong(), flag)
        } finally {
          cancelFlags.remove(id, flag)
        }
      }
      true
    }

    /**
     * Decodes an image into packed 8-bit sRGB (base64), applying EXIF orientation and compositing
     * transparency onto white. Large images are subsampled to stay under [maxPixels].
     */
    AsyncFunction("decodeImageRgb") Coroutine { uri: String, maxPixels: Double ->
      withContext(Dispatchers.Default) { decodeRgb(uri, maxPixels.toLong()) }
    }

    /**
     * Rewrites a PNG with transparent areas onto white, in place, so the picture on screen, the saved
     * thumbnail and the AI all see what decodeRgb measures.
     */
    AsyncFunction("flattenOnWhite") Coroutine { path: String ->
      withContext(Dispatchers.IO) {
        val options = BitmapFactory.Options().apply {
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) inPreferredColorSpace = ColorSpace.get(ColorSpace.Named.SRGB)
        }
        val source = BitmapFactory.decodeFile(path, options) ?: throw DecodeException("Not a valid image")
        if (source.hasAlpha()) {
          val flat = Bitmap.createBitmap(source.width, source.height, Bitmap.Config.ARGB_8888)
          Canvas(flat).apply {
            drawColor(Color.WHITE)
            drawBitmap(source, 0f, 0f, null)
          }
          FileOutputStream(File(path)).use { flat.compress(Bitmap.CompressFormat.PNG, 100, it) }
          flat.recycle()
        }
        source.recycle()
      }
    }

    /** Writes a small solid-color PNG used for the post-install multimodal self-test. */
    AsyncFunction("writeTestImage") Coroutine { path: String, hexColor: String, size: Int ->
      withContext(Dispatchers.IO) {
        val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        bitmap.eraseColor(Color.parseColor(hexColor))
        val file = File(path)
        file.parentFile?.mkdirs()
        FileOutputStream(file).use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
        bitmap.recycle()
        "file://${file.absolutePath}"
      }
    }
  }

  private fun runDownload(id: String, url: String, part: File, expectedBytes: Long, cancelled: AtomicBoolean) {
    part.parentFile?.mkdirs()
    var offset = if (part.isFile) part.length() else 0L
    if (expectedBytes in 1 until offset) {
      // Larger than the real file: cannot be a valid prefix.
      part.delete()
      offset = 0L
    }
    if (expectedBytes > 0 && offset == expectedBytes) {
      sendEvent("onDownloadFinished", mapOf("id" to id, "bytes" to offset.toDouble()))
      return
    }

    var connection: HttpURLConnection? = null
    try {
      connection = openWithRedirects(url, offset)
      val code = connection.responseCode
      when {
        code == HttpURLConnection.HTTP_PARTIAL -> {
          val range = connection.getHeaderField("Content-Range") ?: ""
          if (!range.startsWith("bytes $offset-")) {
            throw IOException("Server returned an unexpected range: $range")
          }
        }
        code == HttpURLConnection.HTTP_OK -> {
          // Server ignored the Range header: start over.
          offset = 0L
        }
        code == 416 -> {
          // Our part file is not a valid prefix any more; discard it so a retry starts clean.
          part.delete()
          fail(id, "range", "Server rejected the resume position (HTTP 416)", offset)
          return
        }
        else -> {
          fail(id, "http", "HTTP $code", offset)
          return
        }
      }

      var downloaded = offset
      var lastEmit = 0L
      connection.inputStream.use { input ->
        FileOutputStream(part, offset > 0).use { output ->
          val buffer = ByteArray(256 * 1024)
          while (true) {
            if (cancelled.get()) {
              output.fd.sync()
              fail(id, "cancelled", "Download paused", downloaded)
              return
            }
            val read = input.read(buffer)
            if (read < 0) break
            output.write(buffer, 0, read)
            downloaded += read
            val now = System.currentTimeMillis()
            if (now - lastEmit >= 250) {
              lastEmit = now
              sendEvent("onDownloadProgress", mapOf("id" to id, "bytes" to downloaded.toDouble()))
            }
          }
          output.fd.sync()
        }
      }

      if (expectedBytes > 0 && downloaded != expectedBytes) {
        fail(id, "incomplete", "Connection closed early ($downloaded of $expectedBytes bytes)", downloaded)
        return
      }
      sendEvent("onDownloadProgress", mapOf("id" to id, "bytes" to downloaded.toDouble()))
      sendEvent("onDownloadFinished", mapOf("id" to id, "bytes" to downloaded.toDouble()))
    } catch (error: IOException) {
      val message = error.message ?: error.javaClass.simpleName
      val code = if (message.contains("ENOSPC") || message.contains("No space left", ignoreCase = true)) "no_space" else "network"
      fail(id, code, message, if (part.isFile) part.length() else 0L)
    } catch (error: Exception) {
      fail(id, "unknown", error.message ?: error.javaClass.simpleName, if (part.isFile) part.length() else 0L)
    } finally {
      connection?.disconnect()
    }
  }

  private fun runImport(id: String, sourceUri: String, part: File, expectedBytes: Long, cancelled: AtomicBoolean) {
    part.parentFile?.mkdirs()
    var copied = 0L
    try {
      val digest = MessageDigest.getInstance("SHA-256")
      openStream(sourceUri).use { input ->
        FileOutputStream(part, false).use { output ->
          val buffer = ByteArray(1 shl 20)
          var lastEmit = 0L
          while (true) {
            if (cancelled.get()) {
              output.fd.sync()
              fail(id, "cancelled", "Import paused", copied)
              return
            }
            val read = input.read(buffer)
            if (read < 0) break
            output.write(buffer, 0, read)
            digest.update(buffer, 0, read)
            copied += read
            if (expectedBytes > 0 && copied > expectedBytes) {
              fail(id, "incomplete", "File is larger than expected", copied)
              return
            }
            val now = System.currentTimeMillis()
            if (now - lastEmit >= 250) {
              lastEmit = now
              sendEvent("onDownloadProgress", mapOf("id" to id, "bytes" to copied.toDouble()))
            }
          }
          output.fd.sync()
        }
      }
      if (expectedBytes > 0 && copied != expectedBytes) {
        fail(id, "incomplete", "File size differs ($copied of $expectedBytes bytes)", copied)
        return
      }
      val hash = digest.digest().joinToString("") { "%02x".format(it) }
      sendEvent("onDownloadProgress", mapOf("id" to id, "bytes" to copied.toDouble()))
      sendEvent("onDownloadFinished", mapOf("id" to id, "bytes" to copied.toDouble(), "sha256" to hash))
    } catch (error: IOException) {
      val message = error.message ?: error.javaClass.simpleName
      val code = if (message.contains("ENOSPC") || message.contains("No space left", ignoreCase = true)) "no_space" else "unknown"
      fail(id, code, message, copied)
    } catch (error: Exception) {
      fail(id, "unknown", error.message ?: error.javaClass.simpleName, copied)
    }
  }

  /** Follows redirects manually so the Range header is sent to every hop (HF redirects to a CDN). */
  private fun openWithRedirects(startUrl: String, offset: Long): HttpURLConnection {
    var current = URL(startUrl)
    repeat(6) {
      val connection = current.openConnection() as HttpURLConnection
      connection.instanceFollowRedirects = false
      connection.connectTimeout = 20_000
      connection.readTimeout = 30_000
      connection.setRequestProperty("User-Agent", "Berwarna-Android/0.2")
      connection.setRequestProperty("Accept-Encoding", "identity")
      if (offset > 0) connection.setRequestProperty("Range", "bytes=$offset-")
      val code = connection.responseCode
      if (code in 300..399) {
        val location = connection.getHeaderField("Location") ?: throw IOException("Redirect without Location")
        connection.disconnect()
        val next = URL(current, location)
        if (next.protocol != "https") throw IOException("Refusing non-HTTPS redirect")
        current = next
      } else {
        return connection
      }
    }
    throw IOException("Too many redirects")
  }

  private fun fail(id: String, code: String, message: String, bytes: Long) {
    sendEvent(
      "onDownloadFailed",
      mapOf("id" to id, "code" to code, "message" to message, "bytes" to bytes.toDouble()),
    )
  }

  private fun openStream(uri: String): InputStream {
    val parsed = Uri.parse(uri)
    return when (parsed.scheme) {
      null, "file" -> FileInputStream(File(parsed.path ?: uri))
      else -> context.contentResolver.openInputStream(parsed) ?: throw DecodeException("Cannot open image")
    }
  }

  private fun decodeRgb(uri: String, maxPixels: Long): Map<String, Any> {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    openStream(uri).use { BitmapFactory.decodeStream(it, null, bounds) }
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) throw DecodeException("Not a valid image")

    var sample = 1
    while ((bounds.outWidth.toLong() / sample) * (bounds.outHeight.toLong() / sample) > maxPixels) sample *= 2

    val options = BitmapFactory.Options().apply {
      inSampleSize = sample
      inPreferredConfig = Bitmap.Config.ARGB_8888
      // Converts images with an embedded ICC profile (e.g. Display P3) to sRGB, like the Python engine.
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        inPreferredColorSpace = ColorSpace.get(ColorSpace.Named.SRGB)
      }
    }
    var bitmap = openStream(uri).use { BitmapFactory.decodeStream(it, null, options) }
      ?: throw DecodeException("Not a valid image")

    val orientation = try {
      openStream(uri).use { ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL) }
    } catch (_: Exception) {
      ExifInterface.ORIENTATION_NORMAL
    }
    val matrix = Matrix()
    when (orientation) {
      ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.setScale(-1f, 1f)
      ExifInterface.ORIENTATION_ROTATE_180 -> matrix.setRotate(180f)
      ExifInterface.ORIENTATION_FLIP_VERTICAL -> matrix.setScale(1f, -1f)
      ExifInterface.ORIENTATION_TRANSPOSE -> { matrix.setRotate(90f); matrix.postScale(-1f, 1f) }
      ExifInterface.ORIENTATION_ROTATE_90 -> matrix.setRotate(90f)
      ExifInterface.ORIENTATION_TRANSVERSE -> { matrix.setRotate(-90f); matrix.postScale(-1f, 1f) }
      ExifInterface.ORIENTATION_ROTATE_270 -> matrix.setRotate(-90f)
    }
    if (!matrix.isIdentity) {
      val rotated = Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true)
      if (rotated !== bitmap) bitmap.recycle()
      bitmap = rotated
    }

    val width = bitmap.width
    val height = bitmap.height
    val pixels = IntArray(width * height)
    bitmap.getPixels(pixels, 0, width, 0, 0, width, height)
    bitmap.recycle()

    val rgb = ByteArray(width * height * 3)
    var o = 0
    for (p in pixels) {
      val a = (p ushr 24) and 0xFF
      var r = (p shr 16) and 0xFF
      var g = (p shr 8) and 0xFF
      var b = p and 0xFF
      if (a < 255) {
        // Composite onto white (same as the Python engine's RGBA handling).
        r = (r * a + 255 * (255 - a) + 127) / 255
        g = (g * a + 255 * (255 - a) + 127) / 255
        b = (b * a + 255 * (255 - a) + 127) / 255
      }
      rgb[o++] = r.toByte()
      rgb[o++] = g.toByte()
      rgb[o++] = b.toByte()
    }
    return mapOf(
      "width" to width,
      "height" to height,
      "subsample" to sample,
      "data" to Base64.encodeToString(rgb, Base64.NO_WRAP),
    )
  }
}
