package com.example

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import com.example.adblock.AdBlockerEngine
import com.example.adblock.BlockReason
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class ExampleRobolectricTest {

  @Test
  fun `app name matches Animetrix`() {
    val context = ApplicationProvider.getApplicationContext<Context>()
    val appName = context.getString(R.string.app_name)
    assertEquals("Animetrix", appName)
  }

  @Test
  fun `ad blocker allows animetrix host and blocks ad networks and redirects`() {
    assertNull(
      AdBlockerEngine.shouldBlockNavigation(
        urlString = "https://animetrix.lat/ver/one-piece-1",
        isMainFrame = true,
        adBlockEnabled = true,
        blockThirdPartyRedirects = true,
      ),
    )

    assertEquals(
      BlockReason.AD_NETWORK,
      AdBlockerEngine.shouldBlockNavigation(
        urlString = "https://cdn.popads.net/pop.js",
        isMainFrame = true,
        adBlockEnabled = true,
        blockThirdPartyRedirects = true,
      ),
    )

    assertEquals(
      BlockReason.THIRD_PARTY_REDIRECT,
      AdBlockerEngine.shouldBlockNavigation(
        urlString = "https://random-redirect-site.com/promo",
        isMainFrame = true,
        adBlockEnabled = true,
        blockThirdPartyRedirects = true,
      ),
    )

    assertEquals(
      BlockReason.MALICIOUS_SCHEME,
      AdBlockerEngine.shouldBlockNavigation(
        urlString = "intent://open#Intent;scheme=market;end",
        isMainFrame = true,
        adBlockEnabled = true,
        blockThirdPartyRedirects = true,
      ),
    )

    assertTrue(AdBlockerEngine.isAdOrTrackerRequest("https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"))
    assertFalse(AdBlockerEngine.isAdOrTrackerRequest("https://animetrix.lat/assets/app.js"))
  }
}
