package app.chesspromax.game

import android.content.pm.ActivityInfo
import android.os.Bundle
import android.view.View
import android.view.WindowManager
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

/**
 * ChessProMax Android shell.
 *
 * - Immersive full screen: status and navigation bars are hidden and come back
 *   only transiently after an edge swipe; they are hidden again whenever the
 *   window regains focus or the activity resumes.
 * - The screen stays on while the game is in the foreground.
 * - Dark background (#0a0908) everywhere, so there is no white flash at start.
 * - The back button never closes the app: every press is delivered to the page
 *   as a `cpm:back` CustomEvent on `window` (see src/core/android.ts), and the
 *   game decides whether to pause, go back or quit (quit_app command).
 * - Phones stay in portrait whatever the sensor says (the layout and the
 *   cinematics are composed for it); tablets follow the system rotation
 *   setting, so a locked rotation is always respected.
 * - Leaving the app (home, app switcher, screen off) sends `cpm:background`,
 *   coming back sends `cpm:foreground`: the page silences its music and sound
 *   while it is not on screen. A WebView keeps playing audio on its own.
 */
class MainActivity : TauriActivity() {
  private var webView: WebView? = null

  private val backCallback = object : OnBackPressedCallback(true) {
    override fun handleOnBackPressed() {
      webView?.evaluateJavascript(BACK_EVENT_SCRIPT, null)
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    window.decorView.setBackgroundColor(BACKGROUND)
    requestedOrientation =
      if (resources.configuration.smallestScreenWidthDp < 600) ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
      else ActivityInfo.SCREEN_ORIENTATION_USER

    // Keep the page out of display cutouts (notches, punch holes): the
    // cutout area stays background colored instead of covering the HUD.
    val content = findViewById<View>(android.R.id.content)
    content.setBackgroundColor(BACKGROUND)
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val cutout = insets.getInsets(WindowInsetsCompat.Type.displayCutout())
      view.setPadding(cutout.left, cutout.top, cutout.right, cutout.bottom)
      WindowInsetsCompat.CONSUMED
    }

    onBackPressedDispatcher.addCallback(this, backCallback)
    hideSystemBars()
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    this.webView = webView
    webView.setBackgroundColor(BACKGROUND)
    webView.settings.mediaPlaybackRequiresUserGesture = false
    // No long-press text selection, callouts or haptic buzz on the board.
    webView.isLongClickable = false
    webView.isHapticFeedbackEnabled = false
    webView.setOnLongClickListener { true }

    // Tauri's app plugin registers its own back handler once its plugins load.
    // Re-adding ours makes it the most recent one, so it runs first.
    backCallback.remove()
    onBackPressedDispatcher.addCallback(this, backCallback)
  }

  override fun onResume() {
    super.onResume()
    hideSystemBars()
    webView?.evaluateJavascript(FOREGROUND_EVENT_SCRIPT, null)
  }

  override fun onPause() {
    webView?.evaluateJavascript(BACKGROUND_EVENT_SCRIPT, null)
    super.onPause()
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (hasFocus) hideSystemBars()
  }

  private fun hideSystemBars() {
    WindowCompat.setDecorFitsSystemWindows(window, false)
    WindowInsetsControllerCompat(window, window.decorView).apply {
      systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
      hide(WindowInsetsCompat.Type.systemBars())
    }
  }

  private companion object {
    val BACKGROUND = 0xFF0A0908.toInt()
    const val BACK_EVENT_SCRIPT = "window.dispatchEvent(new CustomEvent('cpm:back'));"
    const val BACKGROUND_EVENT_SCRIPT = "window.dispatchEvent(new CustomEvent('cpm:background'));"
    const val FOREGROUND_EVENT_SCRIPT = "window.dispatchEvent(new CustomEvent('cpm:foreground'));"
  }
}
