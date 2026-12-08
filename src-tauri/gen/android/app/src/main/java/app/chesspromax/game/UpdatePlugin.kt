package app.chesspromax.game

import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Log
import android.webkit.WebView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

@InvokeArg
class InstallArgs {
  var url: String = ""
  var size: Long = 0
}

@InvokeArg
class OpenUrlArgs {
  var url: String = ""
}

/**
 * In-app update for the Android app (see src-tauri/src/update.rs and
 * src/core/updater.ts).
 *
 * `install` downloads the release APK into the cache and commits it to a
 * PackageInstaller session; the page polls `status` for progress. Android
 * itself refuses an APK that is not signed with this app's key, so a bad or
 * tampered download can never replace the game.
 *
 * Android 8+ only lets the app install once the player has turned on
 * "allow from this source" for it. When that is off, `install` opens that
 * switch first and carries on when the player comes back: the question comes
 * before the download rather than after it, and the install does not depend
 * on the system installer resuming its session after the detour through
 * Settings (on Android 16 it dropped it).
 *
 * Android 12+ then installs without asking (USER_ACTION_NOT_REQUIRED for a
 * self-update); older versions show the system's "update this app?" screen.
 * The system closes the app to replace it.
 *
 * States: idle, permission (the switch is up), downloading, installing,
 * confirm (the system screen is up), done, error (with `error`: aborted,
 * permission, or a message).
 */
@TauriPlugin
class UpdatePlugin(private val activity: Activity) : Plugin(activity) {
  @Volatile private var state = "idle"
  @Volatile private var received = 0L
  @Volatile private var total = 0L
  @Volatile private var error: String? = null
  /** System confirmation screen to show once the app is in front again. */
  @Volatile private var pendingConfirm: Intent? = null
  /** The install that waits for the player to allow installing apps. */
  @Volatile private var pendingInstall: InstallArgs? = null
  /** URL of the complete download in the cache, kept until the install goes through. */
  @Volatile private var downloaded: String? = null
  private var receiverRegistered = false

  private val apkFile: File get() = File(File(activity.cacheDir, "update"), "ChessProMax.apk")

  private val receiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
      when (val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
        PackageInstaller.STATUS_PENDING_USER_ACTION -> {
          val confirm = if (Build.VERSION.SDK_INT >= 33) {
            intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
          } else {
            @Suppress("DEPRECATION")
            intent.getParcelableExtra(Intent.EXTRA_INTENT)
          }
          if (confirm == null) {
            fail("no confirmation screen")
            return
          }
          confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          state = "confirm"
          if (inFront()) showConfirm(confirm) else pendingConfirm = confirm
        }
        PackageInstaller.STATUS_SUCCESS -> {
          state = "done"
          apkFile.delete()
        }
        PackageInstaller.STATUS_FAILURE_ABORTED -> fail("aborted")
        else -> fail(intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "install failed ($status)")
      }
    }
  }

  @Command
  fun install(invoke: Invoke) {
    val args = invoke.parseArgs(InstallArgs::class.java)
    if (!args.url.startsWith("https://")) {
      invoke.reject("the update must come over https")
      return
    }
    synchronized(this) {
      if (state in BUSY) {
        invoke.resolve()
        return
      }
      error = null
      if (Build.VERSION.SDK_INT >= 26 && !activity.packageManager.canRequestPackageInstalls()) {
        pendingInstall = args
        state = "permission"
        openPermissionScreen()
      } else {
        start(args)
      }
    }
    invoke.resolve()
  }

  private fun start(args: InstallArgs) {
    state = "downloading"
    received = 0
    total = args.size
    Thread({
      try {
        if (args.size > 0 && downloaded == args.url && apkFile.length() == args.size) {
          received = args.size
        } else {
          download(args.url, args.size)
          downloaded = args.url
        }
        state = "installing"
        commit()
      } catch (e: Exception) {
        Log.e(TAG, "update failed", e)
        fail(e.message ?: e.javaClass.simpleName)
      }
    }, "cpm-update").start()
  }

  private fun openPermissionScreen() {
    activity.runOnUiThread {
      try {
        val uri = Uri.parse("package:${activity.packageName}")
        activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, uri))
      } catch (e: Exception) {
        // No such screen on this build: let the system installer ask instead.
        Log.w(TAG, "cannot open the install permission screen", e)
        synchronized(this@UpdatePlugin) {
          pendingInstall?.let {
            pendingInstall = null
            start(it)
          }
        }
      }
    }
  }

  /** Opens an https page (Lichess) in the phone's browser. */
  @Command
  fun openUrl(invoke: Invoke) {
    val args = invoke.parseArgs(OpenUrlArgs::class.java)
    if (!args.url.startsWith("https://")) {
      invoke.reject("only https links")
      return
    }
    try {
      val intent = Intent(Intent.ACTION_VIEW, Uri.parse(args.url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      activity.startActivity(intent)
      invoke.resolve()
    } catch (e: Exception) {
      invoke.reject(e.message ?: "no browser")
    }
  }

  @Command
  fun status(invoke: Invoke) {
    val out = JSObject()
    out.put("state", state)
    out.put("received", received)
    out.put("total", total)
    out.put("error", error)
    invoke.resolve(out)
  }

  override fun load(webView: WebView) {
    // A download left over from an update that did not finish.
    if (state == "idle") apkFile.delete()
  }

  override fun onResume() {
    synchronized(this) {
      if (state == "permission") {
        val args = pendingInstall
        pendingInstall = null
        val allowed = Build.VERSION.SDK_INT < 26 || activity.packageManager.canRequestPackageInstalls()
        if (args != null && allowed) start(args) else fail("permission")
      }
    }
    pendingConfirm?.let {
      pendingConfirm = null
      showConfirm(it)
    }
  }

  private fun fail(message: String) {
    error = message
    state = "error"
    // A player who backed out of the install keeps the download for the next try.
    if (message != "aborted") {
      apkFile.delete()
      downloaded = null
    }
  }

  private fun inFront(): Boolean =
    (activity as? AppCompatActivity)?.lifecycle?.currentState?.isAtLeast(Lifecycle.State.RESUMED) ?: true

  private fun showConfirm(intent: Intent) {
    activity.runOnUiThread {
      try {
        activity.startActivity(intent)
      } catch (e: Exception) {
        Log.e(TAG, "cannot show the install screen", e)
        fail(e.message ?: "cannot show the install screen")
      }
    }
  }

  private fun download(url: String, expected: Long) {
    val file = apkFile
    file.parentFile?.mkdirs()
    file.delete()
    var conn = URL(url).openConnection() as HttpURLConnection
    // GitHub answers with redirects to its file host; follow them by hand so
    // a redirect can never leave https.
    var hops = 0
    while (true) {
      conn.connectTimeout = 20_000
      conn.readTimeout = 30_000
      conn.instanceFollowRedirects = false
      conn.setRequestProperty("Accept", "application/octet-stream")
      val code = conn.responseCode
      if (code in 300..399) {
        val next = conn.getHeaderField("Location") ?: throw IllegalStateException("redirect without a location")
        conn.disconnect()
        val target = URL(conn.url, next)
        if (target.protocol != "https" || ++hops > 6) throw IllegalStateException("bad redirect")
        conn = target.openConnection() as HttpURLConnection
        continue
      }
      if (code != 200) throw IllegalStateException("download failed (HTTP $code)")
      break
    }
    val length = conn.contentLengthLong
    if (length > 0) total = length
    conn.inputStream.use { input ->
      file.outputStream().use { output ->
        val buf = ByteArray(256 * 1024)
        while (true) {
          val n = input.read(buf)
          if (n < 0) break
          output.write(buf, 0, n)
          received += n
        }
      }
    }
    conn.disconnect()
    if (expected > 0 && file.length() != expected) {
      throw IllegalStateException("download incomplete (${file.length()} of $expected bytes)")
    }
  }

  private fun commit() {
    registerReceiver()
    val file = apkFile
    val installer = activity.packageManager.packageInstaller
    val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
    params.setAppPackageName(activity.packageName)
    params.setSize(file.length())
    if (Build.VERSION.SDK_INT >= 31) {
      params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
    }
    val sessionId = installer.createSession(params)
    try {
      installer.openSession(sessionId).use { session ->
        file.inputStream().use { input ->
          session.openWrite("base.apk", 0, file.length()).use { output ->
            input.copyTo(output, 256 * 1024)
            session.fsync(output)
          }
        }
        val intent = Intent(ACTION_STATUS).setPackage(activity.packageName)
        var flags = PendingIntent.FLAG_UPDATE_CURRENT
        // The installer adds the status to the intent, so it must be mutable.
        if (Build.VERSION.SDK_INT >= 31) flags = flags or PendingIntent.FLAG_MUTABLE
        val pending = PendingIntent.getBroadcast(activity, sessionId, intent, flags)
        session.commit(pending.intentSender)
      }
    } catch (e: Exception) {
      try {
        installer.abandonSession(sessionId)
      } catch (_: Exception) {
      }
      throw e
    }
  }

  private fun registerReceiver() {
    if (receiverRegistered) return
    ContextCompat.registerReceiver(
      activity.applicationContext,
      receiver,
      IntentFilter(ACTION_STATUS),
      ContextCompat.RECEIVER_NOT_EXPORTED,
    )
    receiverRegistered = true
  }

  private companion object {
    const val TAG = "ChessProMaxUpdate"
    const val ACTION_STATUS = "app.chesspromax.game.UPDATE_STATUS"
    val BUSY = setOf("permission", "downloading", "installing", "confirm")
  }
}
