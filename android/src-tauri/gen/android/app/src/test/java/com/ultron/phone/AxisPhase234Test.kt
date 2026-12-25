package com.ultron.phone

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AxisPhase234Test {

    @Test
    fun `computeNextRunMs calculates interval_minutes with 15 min floor`() {
        val now = 1_700_000_000_000L
        assertEquals(now + 15 * 60_000L, AxisTaskDb.computeNextRunMs("interval_minutes", "", 5, now))
        assertEquals(now + 30 * 60_000L, AxisTaskDb.computeNextRunMs("interval_minutes", "", 30, now))
    }

    @Test
    fun `computeNextRunMs parses daily HH mm strictly in future`() {
        val now = 1_700_000_000_000L
        val next = AxisTaskDb.computeNextRunMs("daily", "08:30", 0, now)
        assertTrue("next run should be > now", next > now)
        assertTrue("next run should be within 24h", next - now <= 24L * 3600_000L + 60_000L)
    }

    @Test
    fun `parseFrontmatter extracts Sanna style SKILL md metadata`() {
        val md = """
            ---
            name: Resumen Diario
            category: productividad
            description: "Genera resumen matutino de noticias"
            ---
            # Instrucciones
            Buscar noticias y guardar reporte.
        """.trimIndent()
        val fm = AxisWorkspaceManager.parseFrontmatter(md)
        assertEquals("Resumen Diario", fm["name"])
        assertEquals("productividad", fm["category"])
        assertEquals("Genera resumen matutino de noticias", fm["description"])
    }

    @Test
    fun `htmlToCleanText removes script style and tags and decodes entities`() {
        val html = """
            <html><head><style>body{color:red}</style><script>alert("x")</script></head>
            <body><h1>Hola &amp; Bienvenido</h1><p>Texto &quot;limpio&quot; de AXIS.</p></body></html>
        """.trimIndent()
        val clean = AxisWebResearcher.htmlToCleanText(html)
        assertFalse(clean.contains("alert"))
        assertFalse(clean.contains("color:red"))
        assertTrue(clean.contains("Hola & Bienvenido"))
        assertTrue(clean.contains("Texto \"limpio\" de AXIS."))
    }

    @Test
    fun `SecurityGateEngine enforces auto, strict, cache TTL, task approvals, and financial ALWAYS_ASK`() {
        var now = 1_000_000L
        val gate = SecurityGateEngine(ttlMs = 300_000L, clock = { now })

        // 1. Read-only search is auto-allowed in AUTO and STRICT
        val search = gate.evaluate(
            AgentToolsSchema.TOOL_WEB_SEARCH_AND_SCRAPE,
            mapOf("mode" to "search", "query" to "HyperOS 4"),
            AgentToolsSchema.SecurityMode.STRICT,
            taskSessionId = "sess1",
        )
        assertEquals(SecurityGateEngine.Decision.ALLOW, search.decision)

        // 2. Scheduling a task requires confirmation in AUTO, then caches after grantApproval('once') for 5 min
        val taskArgs = mapOf("operation" to "create", "name" to "Briefing", "instruction" to "Resumen")
        val first = gate.evaluate(AgentToolsSchema.TOOL_CREATE_SCHEDULED_TASK, taskArgs, AgentToolsSchema.SecurityMode.AUTO, "sess1")
        assertEquals(SecurityGateEngine.Decision.NEEDS_CONFIRMATION, first.decision)
        assertTrue(first.canAllowForTask)

        gate.grantApproval(first.risk.fingerprint, AgentToolsSchema.TOOL_CREATE_SCHEDULED_TASK, "once", "sess1", false)
        val cached = gate.evaluate(AgentToolsSchema.TOOL_CREATE_SCHEDULED_TASK, taskArgs, AgentToolsSchema.SecurityMode.AUTO, "sess1")
        assertEquals(SecurityGateEngine.Decision.ALLOW, cached.decision)
        assertTrue(cached.cachedApproval)

        // After 5 min TTL expires, asks again
        now += 301_000L
        val expired = gate.evaluate(AgentToolsSchema.TOOL_CREATE_SCHEDULED_TASK, taskArgs, AgentToolsSchema.SecurityMode.AUTO, "sess1")
        assertEquals(SecurityGateEngine.Decision.NEEDS_CONFIRMATION, expired.decision)

        // 3. TASK_WIDE ui_automation respects 'task' grant across different args in same session
        val ui1 = gate.evaluate(
            AgentToolsSchema.TOOL_DEVICE_ACTION,
            mapOf("category" to "ui_automation", "action" to "tap", "target" to "Configuración"),
            AgentToolsSchema.SecurityMode.AUTO,
            "sess1",
        )
        assertEquals(SecurityGateEngine.Decision.NEEDS_CONFIRMATION, ui1.decision)
        gate.grantApproval(ui1.risk.fingerprint, AgentToolsSchema.TOOL_DEVICE_ACTION, "task", "sess1", false)
        val ui2 = gate.evaluate(
            AgentToolsSchema.TOOL_DEVICE_ACTION,
            mapOf("category" to "ui_automation", "action" to "tap", "target" to "Batería"),
            AgentToolsSchema.SecurityMode.AUTO,
            "sess1",
        )
        assertEquals(SecurityGateEngine.Decision.ALLOW, ui2.decision)

        // 4. Financial / payment action is NEVER cached or task-wide approved
        val payArgs = mapOf("category" to "ui_automation", "action" to "pay", "target" to "MercadoPago", "is_financial" to true)
        val pay1 = gate.evaluate(AgentToolsSchema.TOOL_DEVICE_ACTION, payArgs, AgentToolsSchema.SecurityMode.OFF, "sess1")
        assertEquals(SecurityGateEngine.Decision.NEEDS_CONFIRMATION, pay1.decision)
        assertFalse(pay1.canAllowForTask)
        gate.grantApproval(pay1.risk.fingerprint, AgentToolsSchema.TOOL_DEVICE_ACTION, "task", "sess1", isFinancialOrAlwaysAsk = true)
        val pay2 = gate.evaluate(AgentToolsSchema.TOOL_DEVICE_ACTION, payArgs, AgentToolsSchema.SecurityMode.OFF, "sess1")
        assertEquals(SecurityGateEngine.Decision.NEEDS_CONFIRMATION, pay2.decision)

        // 5. Background task strictly enforces pre-approved allowlist
        val bgAllowed = gate.evaluate(
            AgentToolsSchema.TOOL_WEB_SEARCH_AND_SCRAPE,
            mapOf("mode" to "search", "query" to "clima"),
            AgentToolsSchema.SecurityMode.AUTO,
            preApprovedTools = setOf(AgentToolsSchema.TOOL_WEB_SEARCH_AND_SCRAPE),
            isBackgroundTask = true,
        )
        assertEquals(SecurityGateEngine.Decision.ALLOW, bgAllowed.decision)

        val bgBlocked = gate.evaluate(
            AgentToolsSchema.TOOL_DEVICE_ACTION,
            mapOf("category" to "communication", "action" to "send_message", "target" to "Juan"),
            AgentToolsSchema.SecurityMode.OFF,
            preApprovedTools = setOf(AgentToolsSchema.TOOL_DEVICE_ACTION),
            isBackgroundTask = true,
        )
        assertEquals(SecurityGateEngine.Decision.BLOCKED, bgBlocked.decision)
    }
}
