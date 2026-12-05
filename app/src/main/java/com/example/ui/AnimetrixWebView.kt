package com.example.ui

import android.annotation.SuppressLint
import android.graphics.Bitmap
import android.os.Message
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import com.example.adblock.AdBlockerEngine
import com.example.adblock.BlockReason

class InkaflixJsBridge(
  private val onBlocked: (String, BlockReason) -> Unit,
) {
  @JavascriptInterface
  fun onPopupBlocked(detail: String) {
    val sanitized = detail.take(64).ifBlank { "popup" }
    onBlocked(sanitized, BlockReason.POPUP_WINDOW)
  }
}

@SuppressLint("SetJavaScriptEnabled", "ClickableViewAccessibility")
@Composable
fun AnimetrixWebView(
  modifier: Modifier = Modifier,
  isAdBlockEnabled: () -> Boolean,
  isStrictThirdPartyBlock: () -> Boolean,
  onWebViewCreated: (WebView) -> Unit,
  onPageStarted: (String) -> Unit,
  onProgressChanged: (Int) -> Unit,
  onPageFinished: (url: String, title: String?, canGoBack: Boolean, canGoForward: Boolean) -> Unit,
  onNavigationUpdated: (canGoBack: Boolean, canGoForward: Boolean) -> Unit,
  onMainFrameError: (String?) -> Unit,
  onBlocked: (String, BlockReason) -> Unit,
  onEnterFullscreen: (View, WebChromeClient.CustomViewCallback) -> Unit,
  onExitFullscreen: () -> Unit,
) {
  val context = LocalContext.current

  val webView = remember {
    WebView(context).apply {
      layoutParams = ViewGroup.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.MATCH_PARENT,
      )
      setBackgroundColor(android.graphics.Color.parseColor("#080A16"))
      overScrollMode = View.OVER_SCROLL_NEVER

      // Hardware guarantee: block multi-touch pinch zoom at touch dispatch level
      setOnTouchListener { _, event ->
        event.pointerCount > 1
      }

      settings.apply {
        javaScriptEnabled = true
        domStorageEnabled = true
        databaseEnabled = true
        mediaPlaybackRequiresUserGesture = false
        allowFileAccess = false
        allowContentAccess = false
        mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        cacheMode = WebSettings.LOAD_DEFAULT
        useWideViewPort = true
        loadWithOverviewMode = true

        // Strictly disable pinch-to-zoom and zoom controls
        setSupportZoom(false)
        builtInZoomControls = false
        displayZoomControls = false

        // Route window.open / target="_blank" to onCreateWindow so we can block popups cleanly
        setSupportMultipleWindows(true)
        javaScriptCanOpenWindowsAutomatically = false
      }

      val webViewInstance = this
      CookieManager.getInstance().apply {
        setAcceptCookie(true)
        setAcceptThirdPartyCookies(webViewInstance, true)
      }

      addJavascriptInterface(InkaflixJsBridge(onBlocked), "InkaflixBridge")

      webViewClient = object : WebViewClient() {
        override fun shouldOverrideUrlLoading(
          view: WebView?,
          request: WebResourceRequest?,
        ): Boolean {
          val url = request?.url?.toString() ?: return false
          val reason = AdBlockerEngine.shouldBlockNavigation(
            urlString = url,
            isMainFrame = request.isForMainFrame,
            adBlockEnabled = isAdBlockEnabled(),
            blockThirdPartyRedirects = isStrictThirdPartyBlock(),
          )
          if (reason != null) {
            val host = request.url?.host ?: url.take(48)
            onBlocked(host, reason)
            return true
          }
          return false
        }

        override fun shouldInterceptRequest(
          view: WebView?,
          request: WebResourceRequest?,
        ): WebResourceResponse? {
          if (!isAdBlockEnabled()) return super.shouldInterceptRequest(view, request)
          val url = request?.url?.toString() ?: return super.shouldInterceptRequest(view, request)

          if (AdBlockerEngine.isAdOrTrackerRequest(url)) {
            val host = request.url?.host ?: "ad-resource"
            onBlocked(host, BlockReason.AD_NETWORK)
            return AdBlockerEngine.emptyWebResponse()
          }
          return super.shouldInterceptRequest(view, request)
        }

        override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
          super.onPageStarted(view, url, favicon)
          val currentUrl = url ?: AdBlockerEngine.HOME_URL
          onPageStarted(currentUrl)
          view?.evaluateJavascript(
            AdBlockerEngine.buildProtectionScript(isAdBlockEnabled()),
            null,
          )
        }

        override fun onPageFinished(view: WebView?, url: String?) {
          super.onPageFinished(view, url)
          view?.evaluateJavascript(
            AdBlockerEngine.buildProtectionScript(isAdBlockEnabled()),
            null,
          )
          onPageFinished(
            url ?: AdBlockerEngine.HOME_URL,
            view?.title,
            view?.canGoBack() == true,
            view?.canGoForward() == true,
          )
        }

        override fun doUpdateVisitedHistory(view: WebView?, url: String?, isReload: Boolean) {
          super.doUpdateVisitedHistory(view, url, isReload)
          onNavigationUpdated(view?.canGoBack() == true, view?.canGoForward() == true)
        }

        override fun onReceivedError(
          view: WebView?,
          request: WebResourceRequest?,
          error: WebResourceError?,
        ) {
          super.onReceivedError(view, request, error)
          if (request?.isForMainFrame == true) {
            onMainFrameError(error?.description?.toString())
          }
        }
      }

      webChromeClient = object : WebChromeClient() {
        override fun onProgressChanged(view: WebView?, newProgress: Int) {
          super.onProgressChanged(view, newProgress)
          onProgressChanged(newProgress)
        }

        override fun onCreateWindow(
          view: WebView?,
          isDialog: Boolean,
          isUserGesture: Boolean,
          resultMsg: Message?,
        ): Boolean {
          if (isAdBlockEnabled()) {
            onBlocked("popup-window", BlockReason.POPUP_WINDOW)
            return false
          }
          return false
        }

        // Sin la ventana "Confirmar navegación": se sigue de largo y, si era un anuncio que intentaba
        // sacarte a otro sitio, shouldOverrideUrlLoading lo bloquea igual (sin mostrar nada).
        override fun onJsBeforeUnload(
          view: WebView?,
          url: String?,
          message: String?,
          result: android.webkit.JsResult?,
        ): Boolean {
          result?.confirm()
          return true
        }

        override fun onShowCustomView(view: View?, callback: CustomViewCallback?) {
          if (view != null && callback != null) {
            onEnterFullscreen(view, callback)
          }
        }

        override fun onHideCustomView() {
          onExitFullscreen()
        }
      }

      loadUrl(AdBlockerEngine.HOME_URL)
    }
  }

  DisposableEffect(webView) {
    onWebViewCreated(webView)
    onDispose {
      webView.stopLoading()
      webView.destroy()
    }
  }

  AndroidView(
    factory = {
      FrameLayout(context).apply {
        layoutParams = ViewGroup.LayoutParams(
          ViewGroup.LayoutParams.MATCH_PARENT,
          ViewGroup.LayoutParams.MATCH_PARENT,
        )
        (webView.parent as? ViewGroup)?.removeView(webView)
        addView(webView)
      }
    },
    modifier = modifier,
  )
}
