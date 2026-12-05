package lat.animetrix.app.studio.adblock

import android.net.Uri
import android.webkit.WebResourceResponse
import java.io.ByteArrayInputStream

enum class BlockReason {
  AD_NETWORK,
  POPUP_WINDOW,
  THIRD_PARTY_REDIRECT,
  MALICIOUS_SCHEME,
}

data class BlockedEvent(
  val hostOrLabel: String,
  val reason: BlockReason,
  val timestampMs: Long = System.currentTimeMillis(),
)

object AdBlockerEngine {

  const val HOME_URL = "https://animetrix.lat"
  private const val HOME_HOST = "animetrix.lat"

  private val emptyResponseBytes = ByteArray(0)

  fun emptyWebResponse(): WebResourceResponse =
    WebResourceResponse("text/plain", "utf-8", ByteArrayInputStream(emptyResponseBytes))

  private val allowedMainFrameHosts = setOf(
    "animetrix.lat",
    "www.animetrix.lat",
    "challenges.cloudflare.com",
  )

  private val adAndTrackerDomains = setOf(
    // Major ad networks & exchanges
    "doubleclick.net",
    "googlesyndication.com",
    "googleadservices.com",
    "adservice.google.com",
    "pagead2.googlesyndication.com",
    "tpc.googlesyndication.com",
    "fundingchoicesmessages.google.com",
    "ads.google.com",
    "google-analytics.com",
    "googletagmanager.com",
    "googletagservices.com",
    "adnxs.com",
    "appnexus.com",
    "rubiconproject.com",
    "pubmatic.com",
    "openx.net",
    "casalemedia.com",
    "smartadserver.com",
    "criteo.com",
    "criteo.net",
    "bidswitch.net",
    "sharethrough.com",
    "teads.tv",
    "spotxchange.com",
    "taboola.com",
    "outbrain.com",
    "mgid.com",
    "revcontent.com",
    "zergnet.com",
    "media.net",
    "amazon-adsystem.com",
    "ads-twitter.com",
    "connect.facebook.net",
    "ads.yahoo.com",
    "adroll.com",

    // Popunder, popup & anime-site aggressive ad networks
    "popads.net",
    "popcash.net",
    "propellerads.com",
    "propellerclick.com",
    "monetag.com",
    "alwingulla.com",
    "acscdn.com",
    "adsterra.com",
    "highcpmgate.com",
    "highperformanceformat.com",
    "profitablegatecpm.com",
    "effectivegatecpm.com",
    "onclickalgo.com",
    "onclickads.net",
    "onclickmax.com",
    "onclkds.com",
    "hilltopads.net",
    "hilltopads.com",
    "admaven.com",
    "ad-maven.com",
    "d3iz6lralvg779.cloudfront.net",
    "exoclick.com",
    "exosrv.com",
    "realsrv.com",
    "tsyndicate.com",
    "magsrv.com",
    "trafficjunky.net",
    "trafficjunky.com",
    "juicyads.com",
    "adtng.com",
    "trackwilltrk.com",
    "cpmstar.com",
    "a-ads.com",
    "coinzilla.com",
    "bitmedia.io",
    "adsco.re",
    "adspyglass.com",
    "galaksion.com",
    "clickadu.com",
    "clickadilla.com",
    "evadav.com",
    "richads.com",
    "pushame.com",
    "pushwoosh.com",
    "izooto.com",
    "webpushs.com",
    "notifpush.com",
    "propush.me",
    "inpagepush.com",
    "adskeeper.co.uk",
    "adskeeper.com",
    "adskeeper.net",
    "trafficstars.com",
    "ero-advertising.com",
    "plugrush.com",
    "betterbanners.org",
    "whos.amung.us",
    "histats.com",
    "statcounter.com",
    "mc.yandex.ru",
    "yandex.ru",
    "hotjar.com",
    "scorecardresearch.com",
    "quantserve.com",
    "clarity.ms",
    "ouo.io",
    "ouo.press",
    "shrinkme.io",
    "exe.io",
    "bc.vc",
    "adf.ly",
    "linkvertise.com",
    "1xbet.com",
    "bet365.com",
    "melbet.com",
    "mostbet.com",
    "pin-up.casino",
    "stake.com",
    "luckyads.pro",
    "bebi.com",
    "bidvertiser.com",
    "infolinks.com",
    "yllix.com",
    "adcash.com",
    "acint.net",
    "adnium.com",
    "zeropark.com",
    "zeroredirect1.com",
    "zeroredirect2.com",
    "fastclick.net",
    "tribalfusion.com",
    "valueclickmedia.com",
    "serving-sys.com",
    "moatads.com",
    "doubleverify.com",
    "iasds01.com",
    "adsafeprotected.com",
    "eyeota.net",
    "bluekai.com",
    "demdex.net",
    "krxd.net",
    "rlcdn.com",
    "mathtag.com",
    "turn.com",
    "tapad.com",
    "crwdcntrl.net",
    "exelator.com",
    "addthis.com",
    "sharethis.com",
    "unityads.unity3d.com",
    "applovin.com",
    "vungle.com",
    "ironsrc.com",
    "chartboost.com",
    "tapjoy.com",
    "adcolony.com",
    "inmobi.com",
  )

  private val adHostKeywords = listOf(
    "doubleclick",
    "googlesyndication",
    "googleadservices",
    "popads",
    "popcash",
    "propeller",
    "adsterra",
    "monetag",
    "hilltopads",
    "admaven",
    "exoclick",
    "trafficjunky",
    "juicyads",
    "onclick",
    "clickadu",
    "clickadilla",
    "galaksion",
    "richads",
    "evadav",
    "adcash",
    "adserver",
    "adservice",
    "adsystem",
    "adtrack",
    "adclick",
    "popunder",
    "pushnotif",
    "betting",
    "casino",
  )

  private val adUrlPathSignatures = listOf(
    "/pagead/",
    "/ads/",
    "/adserver",
    "/popunder",
    "/popup.",
    "popunder.js",
    "pop.js",
    "ads.js",
    "adbanner",
    "show_ads",
    "prebid",
    "vast.xml",
    "vpaid",
    "invoke.js",
    "/banner/",
    "getads",
    "adview",
  )

  fun isHomeHost(host: String?): Boolean {
    if (host.isNullOrBlank()) return false
    val lower = host.lowercase()
    return lower == HOME_HOST || lower.endsWith(".$HOME_HOST")
  }

  fun isAllowedMainFrameHost(host: String?): Boolean {
    if (host.isNullOrBlank()) return false
    val lower = host.lowercase()
    return allowedMainFrameHosts.any { allowed ->
      lower == allowed || lower.endsWith(".$allowed")
    }
  }

  fun isAdOrTrackerRequest(urlString: String): Boolean {
    val uri = runCatching { Uri.parse(urlString) }.getOrNull() ?: return false
    val host = uri.host?.lowercase() ?: return false

    // Never block core first-party site pages or main API calls unless explicit ad path
    if (isAdHost(host)) return true

    val fullLower = urlString.lowercase()
    if (!isHomeHost(host)) {
      if (adUrlPathSignatures.any { fullLower.contains(it) }) {
        return true
      }
    } else {
      // Even on first-party host, block known injected ad scripts/paths
      if (
        fullLower.contains("popunder") ||
        fullLower.contains("invoke.js") ||
        fullLower.contains("/ads/")
      ) {
        return true
      }
    }

    return false
  }

  /** Solo la lista de redes de anuncios conocidas (sin palabras clave): segura para el reproductor. */
  fun isKnownAdDomain(host: String): Boolean {
    val lower = host.lowercase()
    return adAndTrackerDomains.any { domain -> lower == domain || lower.endsWith(".$domain") }
  }

  fun isAdHost(host: String): Boolean {
    val lower = host.lowercase()
    if (adAndTrackerDomains.any { domain -> lower == domain || lower.endsWith(".$domain") }) {
      return true
    }
    return adHostKeywords.any { keyword -> lower.contains(keyword) }
  }

  fun shouldBlockNavigation(
    urlString: String,
    isMainFrame: Boolean,
    adBlockEnabled: Boolean,
    blockThirdPartyRedirects: Boolean,
  ): BlockReason? {
    val uri = runCatching { Uri.parse(urlString) }.getOrNull() ?: return BlockReason.MALICIOUS_SCHEME
    val scheme = uri.scheme?.lowercase() ?: ""

    // Block external app-store, intent, and non-web schemes used by malicious ads
    if (scheme != "http" && scheme != "https" && scheme != "about" && scheme != "blob" && scheme != "data") {
      return BlockReason.MALICIOUS_SCHEME
    }

    if (!adBlockEnabled) return null

    val host = uri.host?.lowercase() ?: return null
    if (isAdHost(host)) {
      return BlockReason.AD_NETWORK
    }

    if (isMainFrame && blockThirdPartyRedirects && !isAllowedMainFrameHost(host)) {
      return BlockReason.THIRD_PARTY_REDIRECT
    }

    return null
  }

  /**
   * JavaScript injected on every page start/finish to:
   * 1. Force viewport user-scalable=no & block pinch/double-tap zoom.
   * 2. Disable window.open() popups & popunder click-hijacking overlays.
   * 3. Strip third-party ad iframes, banners, and target="_blank" redirects.
   */
  fun buildProtectionScript(adBlockEnabled: Boolean): String {
    val adBlockJs = if (adBlockEnabled) {
      """
      (function() {
        if (!window.__inkaflixAdBlockInstalled) {
          window.__inkaflixAdBlockInstalled = true;

          // Block programmatic popups and popunders
          window.open = function() {
            try { if (window.InkaflixBridge) window.InkaflixBridge.onPopupBlocked('window.open'); } catch(e) {}
            return null;
          };

          // Neutralize target="_blank" links to third-party domains and transparent overlay click-hijackers
          document.addEventListener('click', function(e) {
            var target = e.target;
            while (target && target !== document) {
              if (target.tagName === 'A') {
                var href = target.getAttribute('href') || '';
                var tAttr = (target.getAttribute('target') || '').toLowerCase();
                if (href && (href.startsWith('http://') || href.startsWith('https://'))) {
                  try {
                    var linkHost = new URL(href).hostname.toLowerCase();
                    if (!linkHost.endsWith('animetrix.lat')) {
                      e.preventDefault();
                      e.stopPropagation();
                      e.stopImmediatePropagation();
                      try { if (window.InkaflixBridge) window.InkaflixBridge.onPopupBlocked(linkHost); } catch(err) {}
                      return false;
                    }
                  } catch(err) {}
                }
                if (tAttr === '_blank') {
                  target.setAttribute('target', '_self');
                }
              }
              target = target.parentElement;
            }
          }, true);

          // Cosmetic CSS filter for common banner/popup/overlay ads
          var style = document.getElementById('inkaflix-adblock-css');
          if (!style) {
            style = document.createElement('style');
            style.id = 'inkaflix-adblock-css';
            style.textContent = [
              'ins.adsbygoogle',
              '[id^="google_ads_"]',
              '[id*="ad-banner"]',
              '[class*="ad-banner"]',
              '[class*="banner-ad"]',
              '[id*="popunder"]',
              '[class*="popunder"]',
              'iframe[src*="doubleclick"]',
              'iframe[src*="googlesyndication"]',
              'iframe[src*="popads"]',
              'iframe[src*="adsterra"]',
              'iframe[src*="monetag"]',
              'iframe[src*="propeller"]',
              'iframe[src*="exoclick"]',
              'iframe[src*="juicyads"]',
              'iframe[src*="trafficjunky"]',
              'iframe[src*="realsrv"]',
              'iframe[src*="highcpmgate"]',
              'iframe[src*="profitablegatecpm"]',
              'div[style*="z-index: 2147483647"]',
              'a[style*="z-index: 2147483647"]'
            ].join(',') + ' { display: none !important; visibility: hidden !important; width: 0 !important; height: 0 !important; pointer-events: none !important; }';
            (document.head || document.documentElement).appendChild(style);
          }

          // Periodic cleanup of dynamically injected ad iframes & scripts
          var cleanAds = function() {
            var adTokens = ['doubleclick','googlesyndication','popads','popcash','propeller','adsterra','monetag','hilltopads','admaven','exoclick','juicyads','trafficjunky','realsrv','highcpmgate','profitablegatecpm','onclick'];
            document.querySelectorAll('iframe, script').forEach(function(el) {
              var src = (el.getAttribute('src') || '').toLowerCase();
              if (!src) return;
              for (var i = 0; i < adTokens.length; i++) {
                if (src.indexOf(adTokens[i]) !== -1) {
                  el.remove();
                  try { if (window.InkaflixBridge) window.InkaflixBridge.onPopupBlocked(src.slice(0, 60)); } catch(e) {}
                  break;
                }
              }
            });
          };
          cleanAds();
          if (!window.__inkaflixObserver) {
            window.__inkaflixObserver = new MutationObserver(function() { cleanAds(); });
            if (document.body) {
              window.__inkaflixObserver.observe(document.body, { childList: true, subtree: true });
            }
          }
        }
      })();
      """
    } else {
      ""
    }

    val noZoomJs = """
      (function() {
        if (!window.__inkaflixNoZoomInstalled) {
          window.__inkaflixNoZoomInstalled = true;
          var applyViewport = function() {
            var meta = document.querySelector('meta[name="viewport"]');
            if (!meta) {
              meta = document.createElement('meta');
              meta.name = 'viewport';
              (document.head || document.documentElement).appendChild(meta);
            }
            meta.content = 'width=device-width, initial-scale=1.0, maximum-scale=1.0, minimum-scale=1.0, user-scalable=no';
            if (document.documentElement) {
              document.documentElement.style.touchAction = 'pan-x pan-y';
            }
            if (document.body) {
              document.body.style.touchAction = 'pan-x pan-y';
            }
          };
          applyViewport();
          document.addEventListener('DOMContentLoaded', applyViewport);
          document.addEventListener('touchstart', function(e) {
            if (e.touches && e.touches.length > 1) {
              e.preventDefault();
            }
          }, { passive: false });
          document.addEventListener('touchmove', function(e) {
            if (e.touches && e.touches.length > 1) {
              e.preventDefault();
            }
          }, { passive: false });
          document.addEventListener('gesturestart', function(e) {
            e.preventDefault();
          }, { passive: false });
        }
      })();
    """

    return noZoomJs + "\n" + adBlockJs
  }
}
