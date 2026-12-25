package com.ultron.phone

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AxisMemoryRulesTest {
    @Test fun slugifiesAndFormatsEpisodicHistoryPath() {
        assertEquals("diseno-del-chat-pro-axis", AxisMemoryRules.slugify("Diseño del Chat Pro AXIS!"))
        assertEquals("sesion", AxisMemoryRules.slugify("   !!!   "))
        val (month, file) = AxisMemoryRules.historyPath(1_766_620_800_000L, "Memoria Cero Olvidos")
        assertTrue(month.matches(Regex("""\d{4}-\d{2}""")))
        assertTrue(file.endsWith("_memoria-cero-olvidos.md"))
    }

    @Test fun formatsAndParsesMemoryMarkdownRoundTrip() {
        val items = listOf(
            AxisMemoryRules.MemoryItem(1L, "Hardware", "Usa Poco F8 Pro con HyperOS 4.0", 100L),
            AxisMemoryRules.MemoryItem(2L, "Proyectos", "Creador de AXIS (Open-Axis)", 200L),
        )
        val md = AxisMemoryRules.formatMemoryMarkdown(items)
        assertTrue(md.contains("## Hardware"))
        assertTrue(md.contains("- [#1] Usa Poco F8 Pro con HyperOS 4.0"))
        assertTrue(md.contains("## Proyectos"))

        val parsed = AxisMemoryRules.parseMemoryMarkdown(md)
        assertEquals(
            listOf(
                "Hardware" to "Usa Poco F8 Pro con HyperOS 4.0",
                "Proyectos" to "Creador de AXIS (Open-Axis)",
            ),
            parsed,
        )
    }

    @Test fun formatsEpisodicConversationMarkdownWithYamlFrontmatter() {
        val md = AxisMemoryRules.formatConversationMarkdown(
            id = "conv123",
            title = "Plan AXIS v1.5",
            model = "Google Gemini",
            summary = "Chat Pro y Memoria",
            createdAtMs = 1_766_620_800_000L,
            messages = listOf(
                AxisMemoryRules.MessageRecord(1L, "user", "Hola AXIS", "", 1_766_620_800_000L),
                AxisMemoryRules.MessageRecord(2L, "assistant", "Listo Eduardo.", "Google Gemini", 1_766_620_810_000L),
            ),
        )
        assertTrue(md.startsWith("---"))
        assertTrue(md.contains("title: \"Plan AXIS v1.5\""))
        assertTrue(md.contains("model: \"Google Gemini\""))
        assertTrue(md.contains("### Usuario"))
        assertTrue(md.contains("### AXIS (Google Gemini)"))
    }

    @Test fun sanitizesFtsQueriesSafelyAndDetectsCompaction() {
        assertEquals("hyperos* poco* bateria*", AxisMemoryRules.sanitizeFtsQuery("¿HyperOS \"Poco\" - batería?!"))
        assertEquals("", AxisMemoryRules.sanitizeFtsQuery("a ? !"))
        assertFalse(AxisMemoryRules.needsCompaction(10, 4_000))
        assertTrue(AxisMemoryRules.needsCompaction(30, 4_000))
        assertTrue(AxisMemoryRules.needsCompaction(5, 40_000))
    }
}
