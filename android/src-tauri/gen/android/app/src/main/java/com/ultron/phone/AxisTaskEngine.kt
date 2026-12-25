package com.ultron.phone

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.work.CoroutineWorker
import androidx.work.Data
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.UUID

/**
 * Phase 2: AXIS Proactive Tasks & Routines Engine (Open-Axis by Eduardo Pecchio).
 *
 * Combines:
 * - Nyral's isolated `axis_tasks.db` + persistent `task_runs` audit log + `allow_tools` pre-authorization
 * - Sanna's `AlarmManager` exact scheduling + `BootReceiver` auto-rescheduling + background sub-agent worker
 * - Automatic result recording into `AxisMemoryStore` (MEMORY.md + FTS4) + `GoogleDriveRepository` sync.
 */
class AxisTaskDb(context: Context) : SQLiteOpenHelper(context, "axis_tasks.db", null, 1) {

    data class ScheduledTask(
        val id: String,
        val name: String,
        val instruction: String,
        val scheduleType: String, // once | daily | weekly | interval_minutes
        val triggerSpec: String,  // ISO timestamp or HH:mm
        val intervalMinutes: Int,
        val nextRunAt: Long,
        val allowTools: List<String>,
        val enabled: Boolean,
        val lastRunAt: Long,
        val lastResult: String,
        val createdAt: Long,
    )

    data class TaskRun(
        val id: Long,
        val taskId: String,
        val taskName: String,
        val ranAt: Long,
        val status: String, // ok | error | skipped
        val summary: String,
    )

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE scheduled_tasks (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                instruction TEXT NOT NULL,
                schedule_type TEXT NOT NULL,
                trigger_spec TEXT NOT NULL DEFAULT '',
                interval_minutes INTEGER NOT NULL DEFAULT 0,
                next_run_at INTEGER NOT NULL DEFAULT 0,
                allow_tools TEXT NOT NULL DEFAULT 'notify_user',
                enabled INTEGER NOT NULL DEFAULT 1,
                last_run_at INTEGER NOT NULL DEFAULT 0,
                last_result TEXT NOT NULL DEFAULT '',
                created_at INTEGER NOT NULL
            )
            """.trimIndent(),
        )
        // Audit log without foreign-key cascade (Nyral pattern): persists even if the task is deleted.
        db.execSQL(
            """
            CREATE TABLE task_runs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                task_id TEXT NOT NULL,
                task_name TEXT NOT NULL,
                ran_at INTEGER NOT NULL,
                status TEXT NOT NULL,
                summary TEXT NOT NULL
            )
            """.trimIndent(),
        )
        db.execSQL("CREATE INDEX idx_task_runs_time ON task_runs(ran_at DESC)")
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) = Unit

    @Synchronized
    fun createTask(
        name: String,
        instruction: String,
        scheduleType: String,
        triggerSpec: String,
        intervalMinutes: Int,
        allowTools: List<String>,
    ): ScheduledTask {
        val now = System.currentTimeMillis()
        val id = UUID.randomUUID().toString().take(10)
        val safeInterval = if (scheduleType == "interval_minutes") intervalMinutes.coerceAtLeast(15) else 0
        val nextRun = computeNextRunMs(scheduleType, triggerSpec, safeInterval, now)
        val safeTools = allowTools.ifEmpty { listOf("notify_user") }.distinct()
        val cv = ContentValues().apply {
            put("id", id)
            put("name", name.trim().ifBlank { "Rutina AXIS" }.take(64))
            put("instruction", instruction.trim().take(800))
            put("schedule_type", scheduleType.ifBlank { "once" })
            put("trigger_spec", triggerSpec.trim())
            put("interval_minutes", safeInterval)
            put("next_run_at", nextRun)
            put("allow_tools", safeTools.joinToString(","))
            put("enabled", 1)
            put("last_run_at", 0L)
            put("last_result", "")
            put("created_at", now)
        }
        writableDatabase.insertOrThrow("scheduled_tasks", null, cv)
        return getTask(id)!!
    }

    @Synchronized
    fun getTask(id: String): ScheduledTask? {
        readableDatabase.rawQuery(
            "SELECT id, name, instruction, schedule_type, trigger_spec, interval_minutes, next_run_at, allow_tools, enabled, last_run_at, last_result, created_at FROM scheduled_tasks WHERE id = ?",
            arrayOf(id),
        ).use { cur ->
            if (!cur.moveToFirst()) return null
            return rowToTask(cur)
        }
    }

    @Synchronized
    fun listTasks(): List<ScheduledTask> {
        val out = mutableListOf<ScheduledTask>()
        readableDatabase.rawQuery(
            "SELECT id, name, instruction, schedule_type, trigger_spec, interval_minutes, next_run_at, allow_tools, enabled, last_run_at, last_result, created_at FROM scheduled_tasks ORDER BY enabled DESC, next_run_at ASC",
            null,
        ).use { cur ->
            while (cur.moveToNext()) out += rowToTask(cur)
        }
        return out
    }

    @Synchronized
    fun setEnabled(id: String, enabled: Boolean): ScheduledTask? {
        writableDatabase.update(
            "scheduled_tasks",
            ContentValues().apply { put("enabled", if (enabled) 1 else 0) },
            "id = ?",
            arrayOf(id),
        )
        return getTask(id)
    }

    @Synchronized
    fun deleteTask(id: String) {
        writableDatabase.delete("scheduled_tasks", "id = ?", arrayOf(id))
    }

    @Synchronized
    fun recordRun(task: ScheduledTask, status: String, summary: String) {
        val now = System.currentTimeMillis()
        writableDatabase.insert(
            "task_runs",
            null,
            ContentValues().apply {
                put("task_id", task.id)
                put("task_name", task.name)
                put("ran_at", now)
                put("status", status)
                put("summary", summary.take(500))
            },
        )
        val nextRun = when (task.scheduleType) {
            "once" -> 0L
            else -> computeNextRunMs(task.scheduleType, task.triggerSpec, task.intervalMinutes, now + 1000L)
        }
        writableDatabase.update(
            "scheduled_tasks",
            ContentValues().apply {
                put("last_run_at", now)
                put("last_result", summary.take(300))
                put("next_run_at", nextRun)
                if (task.scheduleType == "once") put("enabled", 0)
            },
            "id = ?",
            arrayOf(task.id),
        )
    }

    @Synchronized
    fun listRecentRuns(limit: Int = 30): List<TaskRun> {
        val out = mutableListOf<TaskRun>()
        readableDatabase.rawQuery(
            "SELECT id, task_id, task_name, ran_at, status, summary FROM task_runs ORDER BY ran_at DESC LIMIT ?",
            arrayOf(limit.toString()),
        ).use { cur ->
            while (cur.moveToNext()) {
                out += TaskRun(cur.getLong(0), cur.getString(1), cur.getString(2), cur.getLong(3), cur.getString(4), cur.getString(5))
            }
        }
        return out
    }

    private fun rowToTask(cur: android.database.Cursor) = ScheduledTask(
        id = cur.getString(0),
        name = cur.getString(1),
        instruction = cur.getString(2),
        scheduleType = cur.getString(3),
        triggerSpec = cur.getString(4),
        intervalMinutes = cur.getInt(5),
        nextRunAt = cur.getLong(6),
        allowTools = cur.getString(7).split(",").map { it.trim() }.filter { it.isNotBlank() },
        enabled = cur.getInt(8) != 0,
        lastRunAt = cur.getLong(9),
        lastResult = cur.getString(10),
        createdAt = cur.getLong(11),
    )

    companion object {
        @Volatile private var instance: AxisTaskDb? = null

        fun get(context: Context): AxisTaskDb =
            instance ?: synchronized(this) {
                instance ?: AxisTaskDb(context.applicationContext).also { instance = it }
            }

        /** Pure schedule calculator supporting once (ISO-8601), daily/weekly (HH:mm), and interval_minutes. */
        fun computeNextRunMs(scheduleType: String, triggerSpec: String, intervalMinutes: Int, nowMs: Long): Long {
            if (scheduleType == "interval_minutes") {
                return nowMs + intervalMinutes.coerceAtLeast(15) * 60_000L
            }
            val hhmm = Regex("""^(\d{1,2}):(\d{2})$""").matchEntire(triggerSpec.trim())
            if (hhmm != null && (scheduleType == "daily" || scheduleType == "weekly" || scheduleType == "once")) {
                val cal = Calendar.getInstance().apply {
                    timeInMillis = nowMs
                    set(Calendar.HOUR_OF_DAY, hhmm.groupValues[1].toInt().coerceIn(0, 23))
                    set(Calendar.MINUTE, hhmm.groupValues[2].toInt().coerceIn(0, 59))
                    set(Calendar.SECOND, 0)
                    set(Calendar.MILLISECOND, 0)
                }
                if (cal.timeInMillis <= nowMs) {
                    cal.add(Calendar.DAY_OF_YEAR, if (scheduleType == "weekly") 7 else 1)
                }
                return cal.timeInMillis
            }
            for (fmt in listOf("yyyy-MM-dd'T'HH:mm:ssXXX", "yyyy-MM-dd'T'HH:mm:ss", "yyyy-MM-dd HH:mm")) {
                val parsed = runCatching { SimpleDateFormat(fmt, Locale.US).parse(triggerSpec.trim())?.time }.getOrNull()
                if (parsed != null && parsed > nowMs) return parsed
            }
            return nowMs + 60_000L
        }
    }
}

object AxisTaskScheduler {
    const val EXTRA_TASK_ID = "axis_task_id"

    fun schedule(context: Context, task: AxisTaskDb.ScheduledTask) {
        if (!task.enabled || task.nextRunAt <= 0L) {
            cancel(context, task.id)
            return
        }
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val pi = buildPendingIntent(context, task.id)
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !am.canScheduleExactAlarms()) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, task.nextRunAt, pi)
            } else {
                am.setAlarmClock(AlarmManager.AlarmClockInfo(task.nextRunAt, pi), pi)
            }
        } catch (_: SecurityException) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, task.nextRunAt, pi)
        }
    }

    fun cancel(context: Context, taskId: String) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        am.cancel(buildPendingIntent(context, taskId))
    }

    fun rescheduleAll(context: Context) {
        val db = AxisTaskDb.get(context)
        val now = System.currentTimeMillis()
        for (task in db.listTasks()) {
            if (!task.enabled) continue
            if (task.nextRunAt in 1L..now) {
                enqueueImmediateRun(context, task.id)
            } else if (task.nextRunAt > now) {
                schedule(context, task)
            }
        }
    }

    fun enqueueImmediateRun(context: Context, taskId: String) {
        val data = Data.Builder().putString(EXTRA_TASK_ID, taskId).build()
        val req = OneTimeWorkRequestBuilder<AxisTaskWorker>().setInputData(data).build()
        WorkManager.getInstance(context).enqueueUniqueWork("axis_task_$taskId", ExistingWorkPolicy.REPLACE, req)
    }

    private fun buildPendingIntent(context: Context, taskId: String): PendingIntent {
        val intent = Intent(context, AxisTaskReceiver::class.java).apply { putExtra(EXTRA_TASK_ID, taskId) }
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        return PendingIntent.getBroadcast(context, taskId.hashCode(), intent, flags)
    }
}

class AxisBootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        AxisTaskScheduler.rescheduleAll(context)
    }
}

class AxisTaskReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val taskId = intent.getStringExtra(AxisTaskScheduler.EXTRA_TASK_ID) ?: return
        AxisTaskScheduler.enqueueImmediateRun(context, taskId)
    }
}

class AxisTaskWorker(
    appContext: Context,
    params: WorkerParameters,
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val taskId = inputData.getString(AxisTaskScheduler.EXTRA_TASK_ID) ?: return Result.success()
        val db = AxisTaskDb.get(applicationContext)
        val task = db.getTask(taskId) ?: return Result.success()
        val allowed = task.allowTools.toSet()

        val resultSummary = runCatching {
            val sb = StringBuilder()
            sb.append("Rutina '${task.name}' ejecutada: ${task.instruction}")
            // If web research is pre-authorized and instruction starts with "buscar:" or "web:"
            val webMatch = Regex("""(?:buscar|investigar|web|search)\s*[:\-]\s*(.+)""", RegexOption.IGNORE_CASE)
                .find(task.instruction)
            if (webMatch != null && "web_search_and_scrape" in allowed) {
                val query = webMatch.groupValues[1].trim().take(160)
                val report = AxisWebResearcher.search(query, maxResults = 3)
                sb.append("\n\n").append(report.take(400))
                if ("create_or_edit_file" in allowed) {
                    val slug = AxisMemoryRules.slugify(task.name)
                    AxisWorkspaceManager.writeFile(
                        applicationContext,
                        "rutinas/${slug}_${SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())}.md",
                        "# ${task.name}\n\n$report\n",
                        append = false,
                    )
                }
            }
            sb.toString()
        }.getOrElse { e ->
            db.recordRun(task, "error", e.message ?: "Error ejecutando rutina")
            return Result.failure()
        }

        db.recordRun(task, "ok", resultSummary)
        // Re-arm recurring tasks
        db.getTask(task.id)?.let { updated ->
            if (updated.enabled && updated.nextRunAt > System.currentTimeMillis()) {
                AxisTaskScheduler.schedule(applicationContext, updated)
            }
        }
        // Record in 3-tier memory + trigger Google Drive debounced sync
        runCatching {
            val mem = AxisMemoryStore.get(applicationContext)
            mem.saveMemory("Rutinas", "Ejecutada '${task.name}': ${resultSummary.replace("\n", " ").take(180)}")
            GoogleDriveRepository(applicationContext).scheduleDebouncedSync(60L)
        }
        postNotification(task.name, resultSummary.take(240))
        return Result.success()
    }

    private fun postNotification(title: String, body: String) {
        val nm = applicationContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val channelId = "axis_proactive_tasks"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            nm.createNotificationChannel(
                NotificationChannel(channelId, "AXIS · Rutinas Proactivas", NotificationManager.IMPORTANCE_DEFAULT),
            )
        }
        val launchIntent = applicationContext.packageManager.getLaunchIntentForPackage(applicationContext.packageName)
        val pi = launchIntent?.let {
            PendingIntent.getActivity(
                applicationContext,
                title.hashCode(),
                it,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
        }
        val notif = NotificationCompat.Builder(applicationContext, channelId)
            .setSmallIcon(android.R.drawable.ic_popup_reminder)
            .setContentTitle("AXIS · $title")
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .apply { if (pi != null) setContentIntent(pi) }
            .build()
        runCatching { nm.notify(title.hashCode(), notif) }
    }
}
