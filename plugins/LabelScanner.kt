package com.medifill.app

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.graphics.Rect
import android.media.ExifInterface
import android.net.Uri
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.Text
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors
import kotlin.math.*

class LabelScanner(private val ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {
  private val worker = Executors.newSingleThreadExecutor()
  override fun getName() = "MediFillScanner"

  override fun invalidate() {
    worker.shutdown()
    super.invalidate()
  }

  private fun decode(uri: Uri): Bitmap {
    require(uri.scheme == "file" || uri.scheme == "content")
    fun stream() = requireNotNull(ctx.contentResolver.openInputStream(uri))
    val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true; inSampleSize = 1 }
    stream().use { BitmapFactory.decodeStream(it, null, opts) }
    require(opts.outWidth > 0 && opts.outHeight > 0)
    while (max(opts.outWidth, opts.outHeight) / opts.inSampleSize > 3000) opts.inSampleSize *= 2
    opts.inJustDecodeBounds = false
    opts.inPreferredConfig = Bitmap.Config.ARGB_8888
    val src = stream().use { requireNotNull(BitmapFactory.decodeStream(it, null, opts)) }
    val orientation = runCatching {
      stream().use { ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1) }
    }.getOrDefault(1)
    val matrix = Matrix()
    val scale = min(1f, 1920f / max(src.width, src.height))
    matrix.setScale(scale, scale)
    when (orientation) {
      3, 4 -> matrix.postRotate(180f)
      5, 6 -> matrix.postRotate(90f)
      7, 8 -> matrix.postRotate(-90f)
    }
    if (orientation in listOf(2, 4, 5, 7)) matrix.postScale(-1f, 1f)
    val result = Bitmap.createBitmap(src, 0, 0, src.width, src.height, matrix, true)
    if (result !== src) src.recycle()
    return result
  }

  // Use boxes from the original pass so peripheral text is still available.
  private fun straighten(src: Bitmap, lines: List<Text.Line>): Bitmap {
    val bounds = Rect()
    val slopes = mutableListOf<Float>()
    for (line in lines) {
      val box = line.boundingBox ?: continue
      if (line.text.length < 2 || box.width() <= 0) continue
      bounds.union(box)
      val p = line.cornerPoints ?: continue
      if (p.size < 2 || box.width() < 2 * box.height()) continue
      val angle = Math.toDegrees(atan2((p[1].y - p[0].y).toDouble(), (p[1].x - p[0].x).toDouble())).toFloat()
      if (abs(angle) <= 35) slopes.add(angle)
    }
    if (bounds.isEmpty || lines.size < 2) bounds.set(0, 0, src.width, src.height)
    val margin = max(24, max(src.width, src.height) / 16)
    bounds.inset(-margin, -margin)
    if (!bounds.intersect(0, 0, src.width, src.height)) return src
    val tilt = slopes.sorted().getOrNull(slopes.size / 2) ?: 0f
    val matrix = Matrix()
    val scale = min(1.6f, 1500f / max(bounds.width(), bounds.height()))
    matrix.setScale(scale, scale)
    if (abs(tilt) >= 1) matrix.postRotate(-tilt)
    return Bitmap.createBitmap(src, bounds.left, bounds.top, bounds.width(), bounds.height(), matrix, true)
  }

  private fun enhance(src: Bitmap, binary: Boolean): Bitmap {
    val w = src.width
    val h = src.height
    val px = IntArray(w * h)
    src.getPixels(px, 0, w, 0, 0, w, h)
    for (i in px.indices) {
      val c = px[i]
      px[i] = if ((c ushr 24) == 0) 255 else
        (77 * ((c ushr 16) and 255) + 150 * ((c ushr 8) and 255) + 29 * (c and 255)) shr 8
    }
    if (binary) {
      // Integral image gives a constant-time local mean for every pixel.
      val stride = w + 1
      val sums = IntArray(stride * (h + 1))
      for (y in 0 until h) {
        var row = 0
        for (x in 0 until w) {
          row += px[y * w + x]
          sums[(y + 1) * stride + x + 1] = sums[y * stride + x + 1] + row
        }
      }
      val r = max(12, min(w, h) / 42)
      for (y in 0 until h) {
        val t = max(0, y - r)
        val b = min(h, y + r + 1)
        for (x in 0 until w) {
          val l = max(0, x - r)
          val right = min(w, x + r + 1)
          val sum = sums[b * stride + right] - sums[t * stride + right] -
            sums[b * stride + l] + sums[t * stride + l]
          val i = y * w + x
          px[i] = if (px[i] < sum / ((b - t) * (right - l)) - 9) -16777216 else -1
        }
      }
    } else {
      // CLAHE: clip and redistribute tile histograms, then blend neighboring mappings.
      val cols = min(8, w)
      val rows = min(8, h)
      val maps = Array(rows * cols) { IntArray(256) }
      for (y in 0 until h) for (x in 0 until w)
        maps[(y * rows / h) * cols + x * cols / w][px[y * w + x]]++
      for (hist in maps) {
        val count = hist.sum()
        val cap = max(1, count * 3 / 256)
        var extra = 0
        for (k in hist.indices) {
          extra += max(0, hist[k] - cap)
          hist[k] = min(cap, hist[k])
        }
        var total = 0
        for (k in hist.indices) {
          total += hist[k] + ((k+1) * extra / 256 - k * extra / 256)
          hist[k] = total * 255 / count
        }
      }
      for (y in 0 until h) {
        val fy = ((y + 0.5f) * rows / h - 0.5f).coerceIn(0f, (rows-1).toFloat())
        val top = fy.toInt() * cols
        val bottom = min(top + cols, (rows-1) * cols)
        val v = fy - fy.toInt()
        for (x in 0 until w) {
          val fx = ((x + 0.5f) * cols / w - 0.5f).coerceIn(0f, (cols-1).toFloat())
          val l = fx.toInt()
          val right = min(cols-1, l+1)
          val u = fx - l
          val i = y*w+x
          val c = px[i]
          val a = maps[top+l][c]*(1-u) + maps[top+right][c]*u
          val b = maps[bottom+l][c]*(1-u) + maps[bottom+right][c]*u
          px[i] = -16777216 or ((a*(1-v)+b*v).roundToInt().coerceIn(0,255)*65793)
        }
      }
    }
    return Bitmap.createBitmap(px, w, h, Bitmap.Config.ARGB_8888)
  }

  @ReactMethod
  fun recognize(path: String, promise: Promise) {
    worker.execute {
      try {
        val src = decode(Uri.parse(path))
        val client = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
        val passes = JSONArray()
        try {
          fun read(bitmap: Bitmap, mode: String): List<Text.Line> {
            val lines = Tasks.await(client.process(InputImage.fromBitmap(bitmap, 0))).textBlocks.flatMap { it.lines }
            val records = JSONArray()
            for (line in lines.take(160)) {
              val box = line.boundingBox ?: continue
              val confidence = line.elements.map { it.confidence }.filter { it > 0f }.average()
              records.put(JSONObject().put("text", line.text).put("x", box.left.toDouble()/bitmap.width)
                .put("y", box.top.toDouble()/bitmap.height).put("width", box.width().toDouble()/bitmap.width)
                .put("height", box.height().toDouble()/bitmap.height)
                .put("confidence", if (confidence.isFinite()) confidence else -1.0))
            }
            passes.put(JSONObject().put("mode", mode).put("lines", records))
            return lines
          }
          val original = read(src, "Original")
          val crop = straighten(src, original)
          if (crop !== src) src.recycle()
          try {
            for (binary in listOf(false, true)) {
              val image = enhance(crop, binary)
              try { read(image, if (binary) "Threshold" else "Contrast") }
              catch (_: Exception) { /* retain other passes */ }
              finally { image.recycle() }
            }
          } finally { crop.recycle() }
        } finally {
          client.close()
          if (!src.isRecycled) src.recycle()
        }
        promise.resolve(passes.toString())
      } catch (_: Exception) {
        promise.reject("IMAGE_ERROR", "Unable to scan this photo.")
      }
    }
  }
}
