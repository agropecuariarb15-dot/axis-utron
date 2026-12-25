package com.ultron.phone

import android.content.Context
import java.util.concurrent.ConcurrentHashMap

/**
 * Phase 5: Human-in-the-Loop (HITL) Security Gate for AXIS (Open-Axis by Eduardo Pecchio).
 *
 * Combines:
 * - Nyral's 3-mode user-controlled SecurityMode (`strict` / `auto` / `off`, strictly immutable by the LLM)
 * - Nyral's 5-minute SHA-256 `(tool + canonicalArgs)` approval cache for non-financial actions
 * - Mika's 3-way user decision (`once` / `task` / `deny`) with financial/destructive ALWAYS_ASK protection.
 *
 * Pure JVM logic lives in [SecurityGateEngine] so JUnit tests verify every policy path with zero Android stubs.
 */
class SecurityGateEngine(
    private val ttlMs: Long = 5L * 60_000L,
    private val clock: () -> Long = { System.currentTimeMillis() },
) {
    enum class Decision { ALLOW, NEEDS_CONFIRMATION, BLOCKED }

    data class GateOutcome(
        val decision: Decision,
        val risk: AgentToolsSchema.RiskAssessment,
        val cachedApproval: Boolean = false,
        val canAllowForTask: Boolean = false,
    )

    // fingerprint -> expiresAtMs (5-minute Nyral cache for non-financial single/auto approvals)
    private val fingerprintCache = ConcurrentHashMap<String, Long>()
    // "taskSessionId::toolName" -> expiresAtMs (Mika task-wide approval for TASK_WIDE tools)
    private val taskApprovals = ConcurrentHashMap<String, Long>()

    fun evaluate(
        toolName: String,
        args: Map<String, Any?>,
        mode: AgentToolsSchema.SecurityMode,
        taskSessionId: String = "",
        preApprovedTools: Set<String> = emptySet(),
        isBackgroundTask: Boolean = false,
    ): GateOutcome {
        val risk = AgentToolsSchema.evaluateRisk(
            toolName = toolName,
            args = args,
            securityMode = mode,
            preApprovedTools = preApprovedTools,
            isBackgroundTask = isBackgroundTask,
        )
        if (isBackgroundTask) {
            return GateOutcome(
                decision = if (risk.allowedInBackgroundTask) Decision.ALLOW else Decision.BLOCKED,
                risk = risk,
                canAllowForTask = false,
            )
        }
        if (risk.confirmation == AgentToolsSchema.ConfirmationScope.NONE) {
            return GateOutcome(Decision.ALLOW, risk, cachedApproval = false, canAllowForTask = false)
        }

        val now = clock()
        pruneExpired(now)

        // Financial / payment / destructive ALWAYS_ASK actions NEVER use cached or task-wide approvals
        if (!risk.isPaymentOrFinancial && risk.confirmation != AgentToolsSchema.ConfirmationScope.ALWAYS_ASK) {
            val fpExpiry = fingerprintCache[risk.fingerprint]
            if (fpExpiry != null && fpExpiry > now) {
                return GateOutcome(Decision.ALLOW, risk, cachedApproval = true, canAllowForTask = false)
            }
            if (taskSessionId.isNotBlank() && risk.confirmation == AgentToolsSchema.ConfirmationScope.TASK_WIDE) {
                val tkExpiry = taskApprovals["$taskSessionId::$toolName"]
                if (tkExpiry != null && tkExpiry > now) {
                    return GateOutcome(Decision.ALLOW, risk, cachedApproval = true, canAllowForTask = true)
                }
            }
        }

        val canTask = !risk.isPaymentOrFinancial &&
            risk.confirmation != AgentToolsSchema.ConfirmationScope.ALWAYS_ASK &&
            taskSessionId.isNotBlank()
        return GateOutcome(Decision.NEEDS_CONFIRMATION, risk, cachedApproval = false, canAllowForTask = canTask)
    }

    /** Records an explicit user approval (`once` or `task`) from the Android UI. */
    fun grantApproval(
        fingerprint: String,
        toolName: String,
        scope: String, // "once" | "task"
        taskSessionId: String = "",
        isFinancialOrAlwaysAsk: Boolean = false,
    ) {
        if (isFinancialOrAlwaysAsk) return // Never cache ALWAYS_ASK approvals
        val now = clock()
        fingerprintCache[fingerprint] = now + ttlMs
        if (scope.equals("task", ignoreCase = true) && taskSessionId.isNotBlank()) {
            taskApprovals["$taskSessionId::$toolName"] = now + ttlMs * 3L // 15-min task window
        }
    }

    fun clearApprovals() {
        fingerprintCache.clear()
        taskApprovals.clear()
    }

    private fun pruneExpired(now: Long) {
        fingerprintCache.entries.removeIf { it.value <= now }
        taskApprovals.entries.removeIf { it.value <= now }
    }
}

object AxisSecurityGate {
    private const val PREFS = "axis_security_gate_prefs"
    private const val KEY_MODE = "security_mode"

    val engine = SecurityGateEngine()

    fun getMode(context: Context): AgentToolsSchema.SecurityMode {
        val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(KEY_MODE, "auto") ?: "auto"
        return when (raw.lowercase()) {
            "strict" -> AgentToolsSchema.SecurityMode.STRICT
            "off" -> AgentToolsSchema.SecurityMode.OFF
            else -> AgentToolsSchema.SecurityMode.AUTO
        }
    }

    /** Only callable from user UI controls — never exposed as an LLM tool parameter. */
    fun setMode(context: Context, mode: String): AgentToolsSchema.SecurityMode {
        val normalized = when (mode.lowercase().trim()) {
            "strict" -> AgentToolsSchema.SecurityMode.STRICT
            "off" -> AgentToolsSchema.SecurityMode.OFF
            else -> AgentToolsSchema.SecurityMode.AUTO
        }
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_MODE, normalized.name.lowercase())
            .apply()
        if (normalized == AgentToolsSchema.SecurityMode.STRICT) {
            engine.clearApprovals()
        }
        return normalized
    }
}
