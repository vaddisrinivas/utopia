package expo.modules.utopiavoice

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class StartTest {
  @Test fun thePictureShowsUntilSomethingIsDrawnAndAgainDuringAReload() = assertEquals(listOf(true, false, true, false), listOf(0, 1, 0, 2).map(::covers))
  @Test fun aLinkBeforeTheFirstScreenIsKept() = assertTrue(keepsLink(drawn = false, hasLink = true))
  @Test fun aLinkJsHearsItselfIsNot() = assertFalse(keepsLink(drawn = true, hasLink = true))
  @Test fun theIconAloneIsNoLink() = assertFalse(keepsLink(drawn = false, hasLink = false))

  private fun props(at: Long, url: String = "app://habits") = """{"apps":[],"open":{"url":"$url","at":$at}}"""
  @Test fun aTappedCardOpensItsApp() = assertEquals("app://habits" to 200L, WidgetOpens.urlIn(props(200), 100))
  @Test fun aTapOpensOnce() = assertNull(WidgetOpens.urlIn(props(200), 200))
  @Test fun aRedrawWithoutATapOpensNothing() = assertNull(WidgetOpens.urlIn("""{"apps":[]}""", 0))
  @Test fun noOrBrokenPropsOpenNothing() { assertNull(WidgetOpens.urlIn(null, 0)); assertNull(WidgetOpens.urlIn("{", 0)); assertNull(WidgetOpens.urlIn(props(200, ""), 0)) }

  @Test fun aShortcutShowsTheIconsDrawing() = assertEquals("\uDB80\uDC01", mark("\uDB80\uDC01", "Money", font = true))
  @Test fun withoutTheFontItsFirstLetter() = assertEquals("M", mark("\uDB80\uDC01", "money", font = false))
  @Test fun anIconsBareNameIsNeverDrawn() = assertEquals("M", mark("cash-fast", "Money", font = true))
  @Test fun anEmojiIsDrawn() = assertEquals("\uD83C\uDFB5", mark("\uD83C\uDFB5", "Audio", font = false))
}
