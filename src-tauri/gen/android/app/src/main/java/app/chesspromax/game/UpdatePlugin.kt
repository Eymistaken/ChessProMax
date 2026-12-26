package app.chesspromax.game

import android.app.Activity
import android.app.DownloadManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Log
import android.webkit.WebView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.content.pm.PackageInfoCompat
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
import java.security.MessageDigest

@InvokeArg
class DownloadArgs {
  var version: String = ""
  var url: String = ""
  var size: Long = 0
  /** Hex SHA-256 of the APK as GitHub lists it; empty when unknown. */
  var sha256: String = ""
}

@InvokeArg
class OpenUrlArgs {
  var url: String = ""
}

/**
 * In-app update for the Android app (see src-tauri/src/update.rs and
 * src/core/updater.ts).
 *
 * `download` hands the release APK to the system's DownloadManager, which
 * carries on while the game is in the background, closed, or the screen is
 * off, and picks up where it was after the connection drops. What is being
 * downloaded is remembered (SharedPreferences), so a game that was closed in
 * between finds the running or finished download again and can go on to
 * `install` it. A phone without a working DownloadManager downloads in the
 * app itself.
 *
 * `install` checks the file and commits it to a PackageInstaller session.
 * Android itself refuses an APK that is not signed with this app's key, so a
 * bad or tampered download can never replace the game.
 *
 * Android 8+ only lets the app install once the player has turned on
 * "allow from this source" for it. When that is off, the switch opens before
 * the download starts and the update carries on when the player comes back:
 * the install then does not depend on the system installer resuming its
 * session after the detour through Settings (on Android 16 it dropped it).
 * Android 11 restarts the app when that switch is turned on, so the waiting
 * update is remembered as well.
 *
 * Android 12+ is first asked to install without a question
 * (USER_ACTION_NOT_REQUIRED for a self-update). When Play Protect steps in
 * with its "scan this app?" question, Android reports that attempt as
 * aborted, whatever the player answers. That is not a failure: the same file
 * goes straight into a second session that shows Android's own "update this
 * app?" screen, which is what goes through after a scan. Older versions show
 * that screen from the start. The system closes the app to replace it.
 *
 * States: idle, permission (the switch is up), downloading, downloaded,
 * installing, confirm (the system screen is up), done, error (with `error`).
 * `note` says why the update stopped without anything being wrong: aborted
 * (the player closed the install screen), blocked (the phone refused it) or
 * permission (the switch stayed off).
 */
@TauriPlugin
class UpdatePlugin(private val activity: Activity) : Plugin(activity) {
  @Volatile private var state = "idle"
  @Volatile private var received = 0L
  @Volatile private var total = 0L
  /** The download is on hold until there is a connection. */
  @Volatile private var waiting = false
  @Volatile private var error: String? = null
  @Volatile private var note: String? = null
  /** The player asked for this update since the app started: install it as soon as it is here. */
  @Volatile private var auto = false
  /** System confirmation screen to show once the app is in front again. */
  @Volatile private var pendingConfirm: Intent? = null
  /** What waits for the player to allow installing apps. */
  @Volatile private var pendingStep: (() -> Unit)? = null
  /** Counts in-app downloads, so one that was dropped cannot report into the next. */
  @Volatile private var downloadRun = 0
  @Volatile private var sessionId = -1
  /** Installs tried with the current file; the first one is the silent one on Android 12+. */
  @Volatile private var attempt = 0
  private var receiverRegistered = false

  private val app: Context = activity.applicationContext
  private val prefs = app.getSharedPreferences("cpm-update", Context.MODE_PRIVATE)
  private val main = Handler(Looper.getMainLooper())
  private val downloads: DownloadManager?
    get() = app.getSystemService(Context.DOWNLOAD_SERVICE) as? DownloadManager

  // ---------------------------------------------------------- saved download

  private val savedVersion: String get() = prefs.getString("version", "") ?: ""
  private val savedSize: Long get() = prefs.getLong("size", 0)
  private val downloadId: Long get() = prefs.getLong("downloadId", -1)
  private val apkDir: File get() = File(app.getExternalFilesDir(null) ?: app.cacheDir, "update")

  private fun apkFile(version: String = savedVersion) = File(apkDir, "ChessProMax-$version.apk")

  private fun complete(): Boolean {
    val version = savedVersion
    if (version.isEmpty() || !prefs.getBoolean("complete", false)) return false
    val length = apkFile(version).length()
    return length > 0 && (savedSize <= 0 || length == savedSize)
  }

  private fun save(args: DownloadArgs) {
    prefs.edit()
      .putString("version", args.version)
      .putString("url", args.url)
      .putLong("size", args.size)
      .putString("sha256", args.sha256)
      .putLong("downloadId", -1)
      .putBoolean("complete", false)
      .commit()
  }

  private fun savedArgs() = DownloadArgs().also {
    it.version = savedVersion
    it.url = prefs.getString("url", "") ?: ""
    it.size = savedSize
    it.sha256 = prefs.getString("sha256", "") ?: ""
  }

  /** Stops the download and deletes everything kept of it. */
  private fun clear() {
    downloadRun++
    val id = downloadId
    if (id >= 0) {
      try {
        downloads?.remove(id)
      } catch (e: Exception) {
        Log.w(TAG, "cannot remove the download", e)
      }
    }
    apkDir.listFiles()?.forEach { it.delete() }
    prefs.edit().clear().commit()
  }

  override fun load(webView: WebView) {
    // Where versions before 1.17 kept their download.
    File(app.cacheDir, "update").takeIf { it != apkDir }?.deleteRecursively()
    abandonOldSessions()
    val version = savedVersion
    if (version.isEmpty()) return
    if (versionCodeOf(version) <= BuildConfig.VERSION_CODE) {
      // Installed (or overtaken) since: the file has done its job.
      clear()
      return
    }
    // Android 11 restarts the app when the player allows it to install apps.
    val asked = prefs.getLong("permissionAsked", 0)
    prefs.edit().remove("permissionAsked").apply()
    val allowed = asked > 0 && System.currentTimeMillis() - asked < PERMISSION_MEMORY_MS && mayInstall()
    when {
      complete() -> {
        state = "downloaded"
        auto = allowed
      }
      downloadId >= 0 -> {
        state = "downloading"
        total = savedSize
        refreshDownload()
      }
      allowed -> {
        auto = true
        startDownload(savedArgs())
      }
      // An in-app download ends with the app.
      else -> clear()
    }
  }

  // ---------------------------------------------------------------- commands

  @Command
  fun download(invoke: Invoke) {
    val args = invoke.parseArgs(DownloadArgs::class.java)
    if (!args.url.startsWith("https://")) {
      invoke.reject("the update must come over https")
      return
    }
    if (!VERSION.matches(args.version)) {
      invoke.reject("bad version")
      return
    }
    synchronized(this) {
      val busy = state == "permission" || state == "installing" || state == "confirm"
      if (busy || (state == "downloading" && savedVersion == args.version)) {
        invoke.resolve()
        return
      }
      auto = true
      if (!(savedVersion == args.version && complete())) {
        clear()
        save(args)
      }
      withPermission { startDownload(args) }
    }
    invoke.resolve()
  }

  /** Installs the finished download. */
  @Command
  fun install(invoke: Invoke) {
    synchronized(this) {
      if (state != "downloaded" && state != "error") {
        invoke.resolve()
        return
      }
      if (!complete()) {
        invoke.reject("nothing to install")
        return
      }
      auto = false
      withPermission { startInstall() }
    }
    invoke.resolve()
  }

  /** Forgets the download, because a newer version is out. */
  @Command
  fun discard(invoke: Invoke) {
    synchronized(this) {
      if (state != "installing" && state != "confirm" && state != "permission") {
        clear()
        auto = false
        error = null
        note = null
        state = "idle"
      }
    }
    invoke.resolve()
  }

  @Command
  fun status(invoke: Invoke) {
    refreshDownload()
    val out = JSObject()
    out.put("state", state)
    out.put("version", savedVersion)
    out.put("received", received)
    out.put("total", total)
    out.put("waiting", waiting)
    out.put("error", error)
    out.put("note", note)
    out.put("auto", auto)
    out.put("autoBlocker", autoBlocker())
    invoke.resolve(out)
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

  // --------------------------------------------------- Samsung's Auto Blocker

  private val autoBlockerScreen = Intent("com.samsung.android.rampart.action.MAIN_SETTING_ACTIVITY")
    .setPackage("com.samsung.android.rampart")

  /** The phone has Auto Blocker with a settings page other apps may open. */
  private val autoBlockerPage: Boolean by lazy {
    val info = autoBlockerScreen.resolveActivity(app.packageManager)
      ?.let { runCatching { app.packageManager.getActivityInfo(it, 0) }.getOrNull() }
    info != null && info.exported
  }

  /**
   * Samsung's Auto Blocker stops apps that do not come from a store. "on" and
   * "off" when the phone lets the app read the switch (Samsung keeps it under
   * its internal name, rampart, and newer versions keep it to themselves),
   * "unknown" when the phone has Auto Blocker but does not say, "none"
   * everywhere else.
   */
  private fun autoBlocker(): String {
    if (!Build.MANUFACTURER.equals("samsung", ignoreCase = true)) return "none"
    val value = try {
      Settings.Secure.getString(app.contentResolver, "rampart_main_switch_enabled")
    } catch (_: Exception) {
      return "unknown"
    }
    return when (value) {
      null, "" -> if (autoBlockerPage) "unknown" else "none"
      "0" -> "off"
      else -> "on"
    }
  }

  /** Opens Auto Blocker's page, or the closest settings page there is. Only the player switches it. */
  @Command
  fun openAutoBlocker(invoke: Invoke) {
    val screens = listOf(autoBlockerScreen, Intent(Settings.ACTION_SECURITY_SETTINGS), Intent(Settings.ACTION_SETTINGS))
    for (screen in screens) {
      try {
        activity.startActivity(screen)
        invoke.resolve()
        return
      } catch (e: Exception) {
        Log.w(TAG, "cannot open ${screen.action}", e)
      }
    }
    invoke.reject("no settings page")
  }

  // -------------------------------------------------------------- permission

  private fun mayInstall(): Boolean =
    Build.VERSION.SDK_INT < 26 || app.packageManager.canRequestPackageInstalls()

  /** Runs `step`, after a stop at the "allow from this source" switch when that is still off. */
  private fun withPermission(step: () -> Unit) {
    error = null
    note = null
    if (mayInstall()) {
      step()
      return
    }
    pendingStep = step
    state = "permission"
    prefs.edit().putLong("permissionAsked", System.currentTimeMillis()).commit()
    activity.runOnUiThread {
      try {
        val uri = Uri.parse("package:${activity.packageName}")
        activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, uri))
      } catch (e: Exception) {
        // No such screen on this build: let the system installer ask instead.
        Log.w(TAG, "cannot open the install permission screen", e)
        synchronized(this@UpdatePlugin) { takePendingStep()?.invoke() }
      }
    }
  }

  private fun takePendingStep(): (() -> Unit)? {
    val step = pendingStep
    pendingStep = null
    prefs.edit().remove("permissionAsked").apply()
    return step
  }

  override fun onResume() {
    synchronized(this) {
      if (state == "permission") {
        val step = takePendingStep()
        if (step != null && mayInstall()) step() else stopped("permission")
      }
    }
    pendingConfirm?.let {
      pendingConfirm = null
      showConfirm(it)
      return
    }
    // Back from Android's install screen. Either the install is running and
    // closes the app any moment, or the player left the screen without an
    // answer: then offer to go on instead of waiting forever.
    if (state == "confirm") {
      val session = sessionId
      main.postDelayed({
        synchronized(this) {
          if (state == "confirm" && sessionId == session && inFront()) stopped("aborted")
        }
      }, CONFIRM_WAIT_MS)
    }
  }

  /** The update stopped without anything being wrong; what is downloaded stays. */
  private fun stopped(why: String) {
    note = why
    auto = false
    if (complete()) {
      state = "downloaded"
    } else {
      clear()
      state = "idle"
    }
  }

  private fun fail(message: String) {
    auto = false
    error = message
    state = "error"
  }

  // ---------------------------------------------------------------- download

  private fun startDownload(args: DownloadArgs) {
    if (complete()) {
      state = "downloaded"
      return
    }
    received = 0
    total = args.size
    waiting = false
    state = "downloading"
    val file = apkFile(args.version)
    try {
      file.parentFile?.mkdirs()
      file.delete()
      val manager = downloads ?: throw IllegalStateException("no download manager")
      val request = DownloadManager.Request(Uri.parse(args.url))
        .setTitle("ChessProMax ${args.version}")
        .setMimeType("application/vnd.android.package-archive")
        .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
        .setDestinationUri(Uri.fromFile(file))
      prefs.edit().putLong("downloadId", manager.enqueue(request)).commit()
    } catch (e: Exception) {
      // Switched off on this phone, or no shared storage.
      Log.w(TAG, "no system download, downloading in the app", e)
      downloadInApp(args)
    }
  }

  /** Reads the system download's progress into the fields `status` reports. */
  private fun refreshDownload() {
    synchronized(this) {
      val id = downloadId
      if (state != "downloading" || id < 0) return
      val cursor = try {
        downloads?.query(DownloadManager.Query().setFilterById(id))
      } catch (e: Exception) {
        Log.w(TAG, "cannot read the download", e)
        null
      } ?: return
      cursor.use { c ->
        if (!c.moveToFirst()) {
          // The player canceled it in the notification.
          stopped("canceled")
          return
        }
        fun long(column: String) = c.getLong(c.getColumnIndexOrThrow(column))
        received = long(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR).coerceAtLeast(0)
        long(DownloadManager.COLUMN_TOTAL_SIZE_BYTES).let { if (it > 0) total = it }
        val status = long(DownloadManager.COLUMN_STATUS).toInt()
        waiting = status == DownloadManager.STATUS_PAUSED
        when (status) {
          DownloadManager.STATUS_SUCCESSFUL -> finishDownload()
          DownloadManager.STATUS_FAILED -> {
            val reason = long(DownloadManager.COLUMN_REASON).toInt()
            clear()
            fail(if (reason == DownloadManager.ERROR_INSUFFICIENT_SPACE) "storage" else "download failed ($reason)")
          }
        }
      }
    }
  }

  private fun finishDownload() {
    waiting = false
    prefs.edit().putBoolean("complete", true).commit()
    if (complete()) {
      received = total
      state = "downloaded"
    } else {
      val got = apkFile().length()
      val expected = savedSize
      clear()
      fail("download incomplete ($got of $expected bytes)")
    }
  }

  private fun downloadInApp(args: DownloadArgs) {
    val run = ++downloadRun
    Thread({
      try {
        fetch(args, run)
        synchronized(this) { if (run == downloadRun) finishDownload() }
      } catch (e: Exception) {
        Log.e(TAG, "download failed", e)
        synchronized(this) {
          if (run == downloadRun) {
            clear()
            fail(e.message ?: e.javaClass.simpleName)
          }
        }
      }
    }, "cpm-update").start()
  }

  private fun fetch(args: DownloadArgs, run: Int) {
    val file = apkFile(args.version)
    var conn = URL(args.url).openConnection() as HttpURLConnection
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
    file.parentFile?.mkdirs()
    conn.inputStream.use { input ->
      file.outputStream().use { output ->
        val buf = ByteArray(256 * 1024)
        while (run == downloadRun) {
          val n = input.read(buf)
          if (n < 0) break
          output.write(buf, 0, n)
          received += n
        }
      }
    }
    conn.disconnect()
  }

  // ----------------------------------------------------------------- install

  private val receiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
      if (intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1) != sessionId) return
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
          // Whatever happens from here on, the player has seen Android's screen.
          attempt = maxOf(attempt, FIRST_ASKED)
          state = "confirm"
          if (inFront()) showConfirm(confirm) else pendingConfirm = confirm
        }
        PackageInstaller.STATUS_SUCCESS -> {
          state = "done"
          clear()
        }
        else -> installFailed(status, intent)
      }
    }
  }

  private fun installFailed(status: Int, intent: Intent) {
    val message = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: ""
    val reason = intent.getIntExtra(EXTRA_LEGACY_STATUS, 0)
    Log.w(TAG, "install attempt $attempt ended: status $status, reason $reason, $message")
    when (status) {
      PackageInstaller.STATUS_FAILURE_STORAGE -> fail("storage")
      PackageInstaller.STATUS_FAILURE_INVALID -> {
        clear()
        fail(message.ifEmpty { "bad file" })
      }
      PackageInstaller.STATUS_FAILURE_CONFLICT, PackageInstaller.STATUS_FAILURE_INCOMPATIBLE ->
        fail(message.ifEmpty { "install failed ($status)" })
      else -> {
        // Aborted, blocked, timed out. On Android's own screen that can be the
        // player saying no; anything else is a scan or a check that ended this
        // session, and the next one goes through.
        val refused = attempt >= FIRST_ASKED && (reason == INSTALL_FAILED_ABORTED || message.contains("rejected", ignoreCase = true))
        when {
          refused -> stopped("aborted")
          attempt < LAST_ATTEMPT -> {
            state = "installing"
            inBackground { commit(attempt + 1) }
          }
          else -> stopped("blocked")
        }
      }
    }
  }

  private fun startInstall() {
    state = "installing"
    received = total
    inBackground {
      check(apkFile())
      commit(if (Build.VERSION.SDK_INT >= 31) SILENT else FIRST_ASKED)
    }
  }

  private fun inBackground(work: () -> Unit) {
    Thread({
      try {
        work()
      } catch (e: Exception) {
        Log.e(TAG, "update failed", e)
        fail(e.message ?: e.javaClass.simpleName)
      }
    }, "cpm-update").start()
  }

  /** The file is the one GitHub lists, and a newer version of this app. */
  private fun check(file: File) {
    val want = prefs.getString("sha256", "") ?: ""
    val problem = when {
      want.isNotEmpty() && !sha256(file).equals(want, ignoreCase = true) -> "the download is damaged"
      else -> {
        val info = app.packageManager.getPackageArchiveInfo(file.path, 0)
        when {
          info == null -> "the download is not an app"
          info.packageName != app.packageName -> "the download is another app"
          PackageInfoCompat.getLongVersionCode(info) <= BuildConfig.VERSION_CODE -> "the download is not newer"
          else -> null
        }
      }
    } ?: return
    clear()
    throw IllegalStateException(problem)
  }

  private fun sha256(file: File): String {
    val digest = MessageDigest.getInstance("SHA-256")
    file.inputStream().use { input ->
      val buf = ByteArray(256 * 1024)
      while (true) {
        val n = input.read(buf)
        if (n < 0) break
        digest.update(buf, 0, n)
      }
    }
    return digest.digest().joinToString("") { "%02x".format(it) }
  }

  private fun commit(which: Int) {
    registerReceiver()
    attempt = which
    val file = apkFile()
    val installer = app.packageManager.packageInstaller
    val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
    params.setAppPackageName(app.packageName)
    params.setSize(file.length())
    if (Build.VERSION.SDK_INT >= 31) {
      params.setRequireUserAction(
        if (which == SILENT) PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED
        else PackageInstaller.SessionParams.USER_ACTION_REQUIRED,
      )
    }
    val id = installer.createSession(params)
    sessionId = id
    try {
      installer.openSession(id).use { session ->
        file.inputStream().use { input ->
          session.openWrite("base.apk", 0, file.length()).use { output ->
            input.copyTo(output, 256 * 1024)
            session.fsync(output)
          }
        }
        val intent = Intent(ACTION_STATUS).setPackage(app.packageName)
        var flags = PendingIntent.FLAG_UPDATE_CURRENT
        // The installer adds the status to the intent, so it must be mutable.
        if (Build.VERSION.SDK_INT >= 31) flags = flags or PendingIntent.FLAG_MUTABLE
        val pending = PendingIntent.getBroadcast(app, id, intent, flags)
        session.commit(pending.intentSender)
      }
    } catch (e: Exception) {
      abandon(id)
      throw e
    }
  }

  private fun abandon(id: Int) {
    try {
      app.packageManager.packageInstaller.abandonSession(id)
    } catch (_: Exception) {
    }
  }

  /** Installs cut short by the app closing leave a full copy of the APK behind. */
  private fun abandonOldSessions() {
    try {
      app.packageManager.packageInstaller.mySessions.forEach { abandon(it.sessionId) }
    } catch (e: Exception) {
      Log.w(TAG, "cannot list old install sessions", e)
    }
  }

  private fun registerReceiver() {
    if (receiverRegistered) return
    ContextCompat.registerReceiver(app, receiver, IntentFilter(ACTION_STATUS), ContextCompat.RECEIVER_NOT_EXPORTED)
    receiverRegistered = true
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

  /** 1.17.0 -> 11700, as in build.gradle.kts. */
  private fun versionCodeOf(version: String): Int {
    val (major, minor, patch) = VERSION.matchEntire(version)?.destructured ?: return 0
    return major.toInt() * 10000 + minor.toInt() * 100 + patch.toInt()
  }

  private companion object {
    const val TAG = "ChessProMaxUpdate"
    const val ACTION_STATUS = "app.chesspromax.game.UPDATE_STATUS"
    val VERSION = Regex("""(\d{1,3})\.(\d{1,2})\.(\d{1,2})""")

    /** The attempts to install one file, in order. */
    const val SILENT = 0
    const val FIRST_ASKED = 1
    const val LAST_ATTEMPT = 2

    /** Extra with the exact reason next to EXTRA_STATUS; absent on some phones. */
    const val EXTRA_LEGACY_STATUS = "android.content.pm.extra.LEGACY_STATUS"
    const val INSTALL_FAILED_ABORTED = -115

    const val CONFIRM_WAIT_MS = 20_000L
    const val PERMISSION_MEMORY_MS = 10 * 60_000L
  }
}
