package com.medifill.app

import android.net.Uri
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions

class LabelScanner(private val ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {
  override fun getName() = "MediFillScanner"

  @ReactMethod
  fun recognize(path: String, promise: Promise) {
    try {
      val uri = Uri.parse(path)
      require(uri.scheme == "file" || uri.scheme == "content")
      val image = InputImage.fromFilePath(ctx, uri)
      val client = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
      client.process(image)
        .addOnSuccessListener { result -> promise.resolve(result.text.trim()) }
        .addOnFailureListener { promise.reject("SCAN_FAILED", "Unable to read this image.") }
        .addOnCompleteListener { client.close() }
    } catch (_: Exception) {
      promise.reject("IMAGE_ERROR", "Unable to open this photo.")
    }
  }
}
