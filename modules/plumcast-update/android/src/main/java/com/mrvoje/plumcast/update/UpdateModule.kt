package com.mrvoje.plumcast.update

import android.content.Intent
import android.net.Uri
import android.util.Log
import androidx.core.content.FileProvider
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

/**
 * Opens a downloaded Plumcast APK in Android's installer (.ai/specs/in-app-install.md). The user still confirms
 * there; the first time Android asks to allow "install unknown apps" for Plumcast. Android only replaces Plumcast
 * with an APK signed by the same key. Fails soft: false, never an exception to JS.
 */
class UpdateModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PlumcastUpdate")

    /** `fileUri`: file:// in the app cache (expo-file-system), shared through its FileProvider. */
    Function("install") { fileUri: String ->
      val activity = appContext.currentActivity ?: return@Function false
      try {
        val path = Uri.parse(fileUri).path ?: return@Function false
        val file = File(path)
        if (!file.isFile || !file.canonicalPath.startsWith(activity.cacheDir.canonicalPath + File.separator)) return@Function false
        val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.FileSystemFileProvider", file)
        val intent = Intent(Intent.ACTION_VIEW)
          .setDataAndType(uri, "application/vnd.android.package-archive")
          .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        activity.startActivity(intent)
        true
      } catch (e: Exception) {
        Log.w("Plumcast", "Could not open the installer", e)
        false
      }
    }
  }
}
