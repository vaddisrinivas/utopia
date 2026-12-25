package expo.modules.utopianearby

import org.junit.Assert.assertEquals
import org.junit.Test

/** The same pair as desktop/mac/check.swift: what an iPhone writes is what Android reads. */
class TagNameTest {
  @Test fun anIphonesNameIsTheTagsStart() = assertEquals("00fb7f3e01ff", tagNamed("APt/PgH/"))
  @Test fun anotherDevicesNameIsNoTag() = listOf(null, "", "Lamp", "My Phone", "LongerName").forEach { assertEquals(null, tagNamed(it)) }
}
