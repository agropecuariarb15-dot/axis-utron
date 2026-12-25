package com.ultron.phone

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AgentToolsSchemaTest {

    @Test fun exposesAllFourUnifiedToolsInValidOpenAiSchema() {
        assertEquals(4, AgentToolsSchema.DEFINITIONS.size)
        val names = AgentToolsSchema.DEFINITIONS.map { it.name }.toSet()
        assertEquals(AgentToolsSchema.ALL_TOOL_NAMES, names)
        for (def in AgentToolsSchema.DEFINITIONS) {
            assertTrue(def.description.length > 30)
            assertTrue(def.properties.size >= 6)
            assertTrue(def.required.isNotEmpty())
        }
        val json = AgentToolsSchema.openAiToolsJsonString()
        assertTrue(json.startsWith("[") && json.endsWith("]"))
        for (name in AgentToolsSchema.ALL_TOOL_NAMES) {
            assertTrue("Missing $name in JSON", json.contains("\"name\":\"$name\""))
        }
        assertTrue(json.contains("\"additionalProperties\":false"))
    }

    @Test fun enforcesHumanInTheLoopAndFinancialBlackout() {
        // Financial / banking actions ALWAYS ask and are never allowed in background tasks
        val bankRisk = AgentToolsSchema.evaluateRisk(
            AgentToolsSchema.TOOL_DEVICE_ACTION,
            mapOf("category" to "ui_automation", "action" to "tap", "target" to "com.banesco.movil"),
            AgentToolsSchema.SecurityMode.OFF,
            preApprovedTools = AgentToolsSchema.ALL_TOOL_NAMES,
            isBackgroundTask = true,
        )
        assertEquals(AgentToolsSchema.ToolRiskLevel.IRREVERSIBLE, bankRisk.level)
        assertEquals(AgentToolsSchema.ConfirmationScope.ALWAYS_ASK, bankRisk.confirmation)
        assertTrue(bankRisk.isPaymentOrFinancial)
        assertFalse(bankRisk.allowedInBackgroundTask)
        assertEquals(12, bankRisk.fingerprint.length)

        // Read-only web search runs cleanly without interrupting user
        val webRisk = AgentToolsSchema.evaluateRisk(
            AgentToolsSchema.TOOL_WEB_SEARCH_AND_SCRAPE,
            mapOf("mode" to "search", "query" to "HyperOS 4.0 Poco F8 Pro"),
            AgentToolsSchema.SecurityMode.AUTO,
            preApprovedTools = setOf(AgentToolsSchema.TOOL_WEB_SEARCH_AND_SCRAPE),
            isBackgroundTask = true,
        )
        assertEquals(AgentToolsSchema.ToolRiskLevel.READ_ONLY, webRisk.level)
        assertEquals(AgentToolsSchema.ConfirmationScope.NONE, webRisk.confirmation)
        assertTrue(webRisk.allowedInBackgroundTask)

        // Deleting files always requires confirmation
        val delRisk = AgentToolsSchema.evaluateRisk(
            AgentToolsSchema.TOOL_CREATE_OR_EDIT_FILE,
            mapOf("operation" to "delete", "relative_path" to "notas/vieja.md"),
        )
        assertEquals(AgentToolsSchema.ToolRiskLevel.IRREVERSIBLE, delRisk.level)
        assertEquals(AgentToolsSchema.ConfirmationScope.ALWAYS_ASK, delRisk.confirmation)
    }

    @Test fun blocksPathTraversalAndSsrfTargets() {
        assertTrue(AgentToolsSchema.isPathSafe("notas/resumen.md"))
        assertTrue(AgentToolsSchema.isPathSafe("skills/finanzas/SKILL.md"))
        assertFalse(AgentToolsSchema.isPathSafe("../core/MEMORY.md"))
        assertFalse(AgentToolsSchema.isPathSafe("/etc/passwd"))
        assertFalse(AgentToolsSchema.isPathSafe("C:\\Windows\\system32"))
        assertFalse(AgentToolsSchema.isPathSafe(""))

        assertTrue(AgentToolsSchema.isUrlSafeForFetch("https://docs.android.com/guide"))
        assertFalse(AgentToolsSchema.isUrlSafeForFetch("http://127.0.0.1:8080/admin"))
        assertFalse(AgentToolsSchema.isUrlSafeForFetch("http://192.168.1.1/router"))
        assertFalse(AgentToolsSchema.isUrlSafeForFetch("http://169.254.169.254/latest/meta-data"))
        assertFalse(AgentToolsSchema.isUrlSafeForFetch("http://localhost/secret"))
        assertFalse(AgentToolsSchema.isUrlSafeForFetch("file:///data/local/tmp/x"))
    }

    @Test fun fencesWebContentWithPaginationAndScrubsMemoryAudit() {
        val longText = "A".repeat(4500)
        val fenced = AgentToolsSchema.fenceUntrustedWebContent("https://example.com", longText, maxChars = 1000, offset = 0)
        assertTrue(fenced.startsWith("[UNTRUSTED_WEB_CONTENT"))
        assertTrue(fenced.contains("offset=1000"))
        assertTrue(fenced.endsWith("[/UNTRUSTED_WEB_CONTENT]"))

        val (cat, fact) = AgentToolsSchema.formatMemoryAuditEntry(
            AgentToolsSchema.TOOL_CREATE_OR_EDIT_FILE,
            mapOf("operation" to "create", "relative_path" to "notas/api.md"),
            "Guardado con token sk-1234567890abcdef1234567890",
        )
        assertEquals("Archivos", cat)
        assertFalse(fact.contains("sk-123456"))
        assertTrue(fact.contains("[redacted-key]"))
    }
}
