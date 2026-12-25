# Auditoría Arquitectónica y Benchmark de Agentes Android (`OpenDroid`, `Sanna`, `Nyral`, `Mika`)

**Proyecto destino:** AXIS (`Open-Axis`) — Agente Personal Android + HyperOS 4.0 con Memoria de 3 Niveles (`AxisMemoryStore.kt` + `MEMORY.md` + `historiales/*.md`) y Respaldo en Google Drive (`WorkManager`).  
**Fecha de auditoría de código fuente:** 2026-12-25  
**Repositorios auditados directamente en GitHub:**
1. **OpenDroid:** [`JMAN730/opendroid`](https://github.com/JMAN730/opendroid) (Kotlin + Jetpack Compose + Room + WorkManager + Hilt + Shizuku)
2. **Sanna:** [`sannabotdev/sannabotapp`](https://github.com/sannabotdev/sannabotapp) (React Native + módulos nativos Kotlin + Picovoice Porcupine + HeadlessJS + `SKILL.md`)
3. **Nyral:** [`aixtin/nyral`](https://github.com/aixtin/nyral) (Kotlin puro Android + SQLite `timer.db` + `AlarmManager.setAlarmClock` + Overlay WebView + puerta de seguridad de 3 niveles)
4. **Mika:** [`wangzan101/Mika`](https://github.com/wangzan101/Mika) (Multimódulo `:core` JVM + `:app` Compose + Sandbox `PRoot` ARM64 + `WebScreen`/`PageDigest` + `ConfirmationGate`)

---

## 1. Tabla Comparativa Técnica por Capacidad (Código Fuente Verificado)

### Eje 1: Creación y Ejecución de Tareas / Rutinas Proactivas y Ciclo de Voz

| Repositorio | Clases Exactas Auditadas | Permisos (`AndroidManifest.xml`) | Librerías (`build.gradle*`) | Patrón Destacado Extraíble para AXIS |
| :--- | :--- | :--- | :--- | :--- |
| **OpenDroid** | `HabitRoutineEngine.kt`, `RoutineActions.kt`, `ModelDownloadWorker.kt`, `WakeWordDetector.kt`, `SpeechRecognitionEngine.kt`, `TextToSpeechEngine.kt`, `OpenDroidNotificationListener.kt`, `ApprovalListenGate.kt` | `SCHEDULE_EXACT_ALARM`, `USE_EXACT_ALARM`, `SET_ALARM`, `RECEIVE_BOOT_COMPLETED`, `FOREGROUND_SERVICE_MICROPHONE`, `FOREGROUND_SERVICE_DATA_SYNC`, `WAKE_LOCK`, `POST_NOTIFICATIONS`, `PACKAGE_USAGE_STATS` | `androidx.work:work-runtime-ktx:2.11.2`, `androidx.room:room-runtime:2.8.4`, `com.google.dagger:hilt-android:2.60.1` | Detección de hábitos recurrentes (`HabitRoutineEntity`), re-evaluación dinámica cuando falla un paso (`ReEvaluationEngine`), y puerta de voz para aprobaciones (`VoiceApprovalParser`). |
| **Sanna** | `SchedulerModule.kt`, `SchedulerReceiver.kt`, `SchedulerHeadlessService.kt`, `TimerModule.kt`, `TimerReceiver.kt`, `BootReceiver.kt`, `WakeWordModule.kt`, `SpeechModule.kt`, `TTSModule.kt`, `NotificationListenerService.kt`, `NotificationHeadlessService.kt` | `SCHEDULE_EXACT_ALARM`, `USE_EXACT_ALARM`, `RECORD_AUDIO`, `FOREGROUND_SERVICE_MICROPHONE`, `FOREGROUND_SERVICE_SPECIAL_USE`, `RECEIVE_BOOT_COMPLETED`, `WAKE_LOCK`, `POST_NOTIFICATIONS` | `ai.picovoice:porcupine-android:4.0.0`, `androidx.media3:media3-exoplayer:1.4.1`, `kotlinx-coroutines-android:1.7.3` | Persistencia de programaciones (`one-time`, `interval`, `daily`, `weekly`) con `AlarmManager` + `BootReceiver` que reprograma al reiniciar y dispara un **sub-agente headless** aislado para ejecutar la instrucción y procesar notificaciones. |
| **Nyral** | `TimerTaskDb.kt`, `TimerRunsDb.kt`, `TimerScheduler.kt`, `TimerWakeReceiver.kt`, `TimerBootReceiver.kt`, `TimerBootJobService.kt`, `TimerReconciler.kt`, `TimerRecovery.kt`, `TimerKeepAliveService.kt`, `TimerDispatch.kt` | `SCHEDULE_EXACT_ALARM`, `RECEIVE_BOOT_COMPLETED`, `FOREGROUND_SERVICE_SPECIAL_USE`, `WAKE_LOCK`, `POST_NOTIFICATIONS` | `SQLiteOpenHelper` nativo (`timer.db`), `kotlinx-coroutines-android:1.8.1`, `androidx.media3:media3-exoplayer:1.5.1` | **Mejor diseño de tareas persistentes:** base `timer.db` separada de `memory.db`, tabla de **auditoría de ejecuciones** (`TimerRunsDb`) que sobrevive al borrado, `AlarmManager.setAlarmClock` + `TimerBootJobService` (15 min) + `TimerReconciler` (recuperación de disparos perdidos) y **lista blanca pre-aprobada por tarea (`allow_tools`)**. |
| **Mika** | `MikaVoiceInteractionService.kt`, `MikaVoiceSessionService.kt`, `CallVoiceFailures.kt`, `core/.../run/RunOrigin.kt` | `SCHEDULE_EXACT_ALARM`, `SET_ALARM`, `RECEIVE_BOOT_COMPLETED`, `FOREGROUND_SERVICE_SPECIAL_USE`, `FOREGROUND_SERVICE_MICROPHONE`, `WAKE_LOCK`, `POST_PROMOTED_NOTIFICATIONS` | `sherpa-onnx-2.0.3-static.aar` (ARM64), `kotlinx-coroutines-android`, `androidx.activity:activity-compose` | Separación estricta `:core` (lógica pura JVM testeable) vs `:app` (servicios Android), diferenciación de origen de ejecución (`RunOrigin`: usuario vs tarea programada) y síntesis TTS en hilo de fondo sin bloquear UI. |

---

### Eje 2: Creación, Edición y Gestión de Archivos, Memoria Markdown y `SKILL.md`

| Repositorio | Clases Exactas Auditadas | Permisos (`AndroidManifest.xml`) | Librerías (`build.gradle*`) | Patrón Destacado Extraíble para AXIS |
| :--- | :--- | :--- | :--- | :--- |
| **OpenDroid** | `StorageWorkspaceProvider.kt`, `MemoryManager.kt`, `WorkingMemory.kt`, `SemanticMemory.kt`, `EpisodicMemory.kt`, `PersonalKnowledgeGraph.kt` | Ninguno obligatorio en Android 10+ (`ACTION_OPEN_DOCUMENT_TREE` SAF + `getExternalFilesDir/workspace`); legacy `maxSdkVersion="32"` | `androidx.documentfile:documentfile:1.0.1`, `androidx.room:room-ktx:2.8.4` | **Patrón ideal Play-safe:** combina carpeta elegida por usuario vía SAF (`DocumentFile`) con fallback automático a almacenamiento propio sin pedir `MANAGE_EXTERNAL_STORAGE`. |
| **Sanna** | `assets/skills/*/SKILL.md` (ej. `web-research/SKILL.md`, `gmail/SKILL.md`, `calendar/SKILL.md`, `whatsapp/SKILL.md`), `SkillsSection.tsx`, `useSkillCredentials.ts` | Solo `INTERNET` / permisos declarados por skill en frontmatter YAML | Frontmatter YAML en Markdown (`name`, `category`, `description`, `permissions`, `credentials`) | **Formato `SKILL.md` declarativo:** cada habilidad es un archivo Markdown con cabecera YAML que declara permisos, credenciales requeridas y ejemplos de herramientas; fácil de sincronizar en `/Axis_AI_Memory/core/SKILLS_INDEX.md`. |
| **Nyral** | `WorkTools.kt`, `FileTools.kt`, `FileAuditStore.kt`, `MemoryDb.kt`, `MemoryDbDiary.kt`, `MemoryDbSearch.kt`, `MemoryTools.kt` | `MANAGE_EXTERNAL_STORAGE` (opcional/fallback); escritura principal vía `MediaStore` en `Download/Nyral_work/` | `SQLiteOpenHelper`, `io.noties.markwon:core:4.6.2`, `org.commonmark:commonmark:0.21.0`, `com.github.mwiede:jsch:0.2.26` | Escritura visible en almacenamiento compartido vía `MediaStore` con reporte honesto cuando falta permiso amplio (`notFoundNote`), límite de lectura (`MAX_READ_CHARS`) y auditoría inmutable de borrados (`FileAuditStore`). |
| **Mika** | `AndroidSandbox.kt`, `ProotDevices.kt`, `RootfsInstaller.kt`, `ProcRunner.kt`, `SandboxBridge.kt`, `WorkspaceFileGate.kt`, `WorkspacePathCheck.kt`, `GrantedFolderFiles.kt`, `ShareExporter.kt`, `SkillsSync.kt` | `READ_MEDIA_IMAGES`, `READ_MEDIA_VIDEO`, `READ_MEDIA_AUDIO`, `READ_MEDIA_VISUAL_USER_SELECTED`, SAF (`DocumentsContract`) | `org.tukaani:xz` (descompresión rootfs), `kotlinx-serialization-json`, `PRoot` binario ARM64 (GPL-2.0 — **no empaquetar** para evitar conflicto de licencias y +150 MB de peso) | **Patrón `WorkspaceFileGate` + `WorkspacePathCheck` + `GrantedFolderFiles`:** aislamiento estricto de rutas (bloquea `..`, symlinks fuera del workspace y cuotas de tamaño `SANDBOX_WORKSPACE_MAX_BYTES`) y exportación limpia al almacenamiento compartido vía SAF/MediaStore. |

---

### Eje 3: Búsquedas en Internet y Extracción Web (sin saturar contexto LLM)

| Repositorio | Clases Exactas Auditadas | Permisos (`AndroidManifest.xml`) | Librerías (`build.gradle*`) | Patrón Destacado Extraíble para AXIS |
| :--- | :--- | :--- | :--- | :--- |
| **OpenDroid** | `InformationActions.kt`, `NetworkErrorFormatter.kt` | `INTERNET`, `ACCESS_NETWORK_STATE` | `com.squareup.okhttp3:okhttp-bom:5.4.0`, `com.squareup.retrofit2:retrofit:3.0.0` | Formateo limpio de errores de red sin filtrar claves en la conversación. |
| **Sanna** | `assets/skills/web-research/SKILL.md` (flujo `http` + `check_credential` + `file_storage`) | `INTERNET` | Fetch HTTP nativo hacia Brave Search API / Wikipedia / DuckDuckGo | Estrategia escalonada de fuentes (API estructurada si hay clave -> fallback gratuito DuckDuckGo/Wikipedia) + guardar informes de investigación como archivos `.md`. |
| **Nyral** | `WebSearch.kt`, `WebFetch.kt`, `WebNet.kt`, `WebTools.kt`, `BrowserPage.kt`, `BrowserPageScan.kt`, `BrowserPageJsBridge.kt`, `BrowserHighlightView.kt`, `BrowserScanRules.kt` | `INTERNET`, `ACCESS_NETWORK_STATE` | `com.squareup.okhttp3:okhttp:4.12.1`, `android.webkit.WebView`, `org.mozilla:rhino:1.7.15.1` | **Estándar de oro contra prompt injection y bucles:** cascada multi-motor (`Tavily -> Bing RSS -> HTML`), **guardia SSRF** (`ssrfBlocked`), límite de racha de búsquedas (`streakHint` a partir de 4 búsquedas consecutivas), truncado a `max_chars` (3 000–6 000) y **vallado explícito de contenido no confiable** (`[UNTRUSTED WEB CONTENT]`). |
| **Mika** | `WebScreen.kt`, `WebReadOps.kt`, `WebSnapshotOps.kt`, `WebDevtoolsOps.kt`, `PageScript.kt`, `WebTabPool.kt`, `TabBudget.kt`, `core/.../cap/web/PageDigest.kt`, `WebUrlPolicy.kt` | `INTERNET`, `ACCESS_NETWORK_STATE` | `androidx.webkit:webkit`, `okhttp` | **Lectura paginada y lazy-scroll (`PageDigest` + `segment`):** en lugar de volcar 100 KB de HTML al LLM, espera estabilidad del DOM (`CONTENT_STABLE_POLLS`), extrae texto limpio por segmentos (`offset` + `max_chars`) y limita pestañas en memoria (`TabBudget`). |

---

### Eje 4: Control del Dispositivo y Seguridad (*Human-in-the-Loop*)

| Repositorio | Clases Exactas Auditadas | Permisos (`AndroidManifest.xml`) | Librerías (`build.gradle*`) | Patrón Destacado Extraíble para AXIS |
| :--- | :--- | :--- | :--- | :--- |
| **OpenDroid** | `ActionRisk.kt`, `AutoApprovalPolicy.kt`, `PlanApprovalSummary.kt`, `ConfirmationReply.kt`, `TargetAppGuard.kt`, `OpenDroidAccessibilityService.kt` | `BIND_ACCESSIBILITY_SERVICE`, `SYSTEM_ALERT_WINDOW`, `USE_BIOMETRIC`, `WRITE_SETTINGS`, `ACCESS_NOTIFICATION_POLICY`, `moe.shizuku.manager.permission.API_V23` | `dev.rikka.shizuku:api:13.1.5`, AndroidKeyStore AEAD | Escala de 5 niveles (`READ_ONLY`, `REVERSIBLE`, `SENSITIVE`, `ADVANCED_CONTROL`, `IRREVERSIBLE`), bandera inmutable `neverAutoApprove`, y regla `allowsAutomaticFallback`: los planes de alto impacto nunca cambian silenciosamente de proveedor LLM. |
| **Sanna** | `SannaAccessibilityService.kt`, `AccessibilityJobModule.kt`, `AccessibilityHeadlessService.kt`, `AccessibilityHintsModal.tsx` | `BIND_ACCESSIBILITY_SERVICE`, `SYSTEM_ALERT_WINDOW` | Nativo Android Accessibility API | Sub-agente dedicado de accesibilidad que aprende pistas por app sin bloquear la conversación principal. |
| **Nyral** | `SecurityConfig.kt`, `SecurityUi.kt`, `SecurityConfirmReceiver.kt`, `SecurityCenterActivity.kt`, `FileAuditStore.kt` | `BIND_ACCESSIBILITY_SERVICE`, `POST_NOTIFICATIONS` | `AndroidKeyStore` AES/GCM, `PendingIntent` anti-spoofing | **Puerta de seguridad de 3 modos (`strict` / `auto` / `off`)** que **el LLM tiene estrictamente prohibido modificar**, huella `SHA-256(tool+args)` (reutilización de 5 min en modo `auto`), timeout de 2 min por defecto = **DENEGAR**, y bloqueo estricto de tareas en segundo plano a su lista `allow_tools`. |
| **Mika** | `core/.../action/Approval.kt`, `ConfirmDecision.kt`, `MikaAccessibilityService.kt`, `ScreenShareConsent.kt`, `GestureAdmission.kt` | `BIND_ACCESSIBILITY_SERVICE`, `POST_NOTIFICATIONS`, `CALL_PHONE`, `SEND_SMS`, `WRITE_CONTACTS`, `WRITE_CALENDAR` | `dev.rikka.shizuku:api`, `mlkit:text-recognition` | Separación de `ActionRisk` (`Read`, `Change`, `External`, `Irreversible`, `Unknown`), bandera explícita `payment = true` que **siempre pregunta incluso con aprobaciones `Task`-wide**, y 3 respuestas en UI: `Once` (solo esta vez), `Task` (esta tarea) o `Deny`. |

---

## 2. Decisiones Arquitectónicas para AXIS (`Open-Axis`)

1. **NO empaquetar `PRoot` / rootfs Linux (Mika) ni `Hilt`/`Room KSP` pesados (OpenDroid):**
   - `PRoot` es GPL-2.0, suma >150 MB al APK y rompe la simplicidad de compilación en GitHub Actions; para generación de archivos/documentos en Android es infinitamente más limpio, rápido y seguro usar un **Workspace nativo Kotlin (`AxisWorkspaceManager.kt`)** con `WorkspacePathCheck` + `MediaStore`/`SAF` (OpenDroid + Nyral + Mika `WorkspaceFileGate`) que escribe directamente en `Axis_AI_Memory/workspace/` y exporta a `Documents/Axis_AI_Memory/`.
   - Mantener `SQLiteOpenHelper` nativo (como Nyral y nuestro [`AxisMemoryStore.kt`](../android/src-tauri/gen/android/app/src/main/java/com/ultron/phone/AxisMemoryStore.kt)) evita problemas de KSP/AGP 9 en GitHub Actions y compila en segundos.
2. **NO duplicar dependencias innecesarias:**
   - AXIS ya cuenta en [`build.gradle.kts`](../android/src-tauri/gen/android/app/build.gradle.kts) con `okhttp:4.12.0`, `work-runtime-ktx:2.10.0`, `androidx.webkit:webkit:1.14.0`, `litertlm-android:0.21.0` y `SQLite` FTS4 nativo. Todas las nuevas herramientas compilan **con cero dependencias rotas adicionales**.
3. **Integración automática con Memoria de 3 Niveles + Google Drive:**
   - Cada ejecución exitosa de `create_scheduled_task`, `create_or_edit_file`, `web_search_and_scrape` y `device_action` escribe una entrada estructurada vía [`AgentToolsSchema.formatMemoryAuditEntry`](../android/src-tauri/gen/android/app/src/main/java/com/ultron/phone/AgentToolsSchema.kt) en `AxisMemoryStore.saveMemory(...)` (`MEMORY.md` + índice FTS4) y en el archivo de sesión `historiales/YYYY-MM/*.md`, disparando `GoogleDriveRepository.scheduleDebouncedSync(60L)` con `WorkManager`.

---

## 3. Plan de Implementación por Fases (Task List Ordenada)

Todas las fases están diseñadas para compilar en verde con `./gradlew testUniversalDebugUnitTest` y `.github/workflows/build-apk.yml` (`assembleDebug`) tras cada fase:

### Fase 1 — Contrato Unificado de Herramientas, Riesgo y Memoria *(Entregado en este paso)*
- [x] **`android/.../com/ultron/phone/AgentToolsSchema.kt`**: Esquemas JSON OpenAI/Gemini/Claude para `create_scheduled_task`, `create_or_edit_file`, `web_search_and_scrape` y `device_action`, evaluador de riesgo HITL (`evaluateRisk`), guardia SSRF (`isUrlSafeForFetch`), guardia de rutas (`isPathSafe`), vallado de contenido web (`fenceUntrustedWebContent`) y registro automático para `MEMORY.md` + Drive.
- [x] **`android/.../test/com/ultron/phone/AgentToolsSchemaTest.kt`**: Tests JUnit de validación de esquemas JSON, seguridad SSRF/path-traversal, clasificación de riesgo HITL y formato de auditoría en memoria.

### Fase 2 — Motor de Tareas y Rutinas Proactivas (Patrón Nyral `timer.db` + Sanna `AlarmManager`)
- [ ] **`android/.../com/ultron/phone/AxisTaskDb.kt`**: Base SQLite dedicada `axis_tasks.db` con tablas `scheduled_tasks` (incluyendo `allow_tools` pre-aprobadas) y `task_runs` (auditoría de 7 días que persiste aunque se borre la tarea).
- [ ] **`android/.../com/ultron/phone/AxisTaskScheduler.kt`**: Programación exacta vía `AlarmManager.setAlarmClock` + `WorkManager` periódico de reconciliación (15 min) + `AxisBootReceiver.kt` (`RECEIVE_BOOT_COMPLETED`, `TIME_SET`, `TIMEZONE_CHANGED`).
- [ ] **`android/.../com/ultron/phone/AxisTaskWorker.kt`**: Ejecutor en segundo plano que corre la instrucción bajo el límite estricto `allow_tools`, registra resultado en `task_runs`, actualiza `MEMORY.md` y muestra notificación con botón *Cancelar / Ver en chat*.
- [ ] **`android/.../AndroidManifest.xml`**: Declarar `SCHEDULE_EXACT_ALARM`, `RECEIVE_BOOT_COMPLETED` y `<receiver android:name=".AxisBootReceiver" />`.

### Fase 3 — Espacio de Trabajo y Gestión Segura de Archivos (Patrón OpenDroid SAF + Mika `WorkspaceFileGate` + Nyral `WorkTools`)
- [ ] **`android/.../com/ultron/phone/AxisWorkspaceManager.kt`**: Operador `create` / `edit` / `append` / `read` / `list` / `delete` sobre `Axis_AI_Memory/workspace/` con validación `AgentToolsSchema.isPathSafe`, cuota máxima (50 MB), exportación opcional a `Documents/Axis_AI_Memory/workspace/` vía `MediaStore` y sincronización automática vía `GoogleDriveRepository`.
- [ ] **`android/.../com/ultron/phone/AxisSkillsLoader.kt`**: Lector de archivos `SKILL.md` (formato Sanna/OpenClaw con frontmatter YAML) almacenados en `Axis_AI_Memory/skills/` e indexados en `core/SKILLS_INDEX.md`.

### Fase 4 — Investigación Web y Extracción Limpia (Patrón Nyral `WebSearch`/`WebFetch` + Mika `PageDigest`)
- [ ] **`android/.../com/ultron/phone/AxisWebResearcher.kt`**: Búsqueda multi-motor con `OkHttp` (Brave/Tavily si hay clave -> fallback DuckDuckGo HTML / Bing RSS), contador de racha anti-bucle (máx. 4 seguidas), `web_fetch` con `isUrlSafeForFetch` (anti-SSRF), extracción HTML->texto limpio paginada por `offset`/`max_chars` y vallado `fenceUntrustedWebContent`.
- [ ] Guardado automático opcional de informes de investigación en `Axis_AI_Memory/workspace/research_<slug>.md` + referencia en `MEMORY.md`.

### Fase 5 — Puerta Unificada *Human-in-the-Loop* y Plugin Tauri `axistools`
- [ ] **`android/.../com/ultron/phone/AxisSecurityGate.kt`**: Puerta de 3 modos (`strict`, `auto`, `off`, inmutable por el LLM), caché de huella `SHA-256(tool+args)` de 5 min solo para acciones no financieras en modo `auto`, respuestas `Once` / `Task` / `Deny` (timeout 120 s = denegar), integrado con la píldora flotante de [`PilotService.kt`](../android/src-tauri/gen/android/app/src/main/java/com/ultron/phone/PilotService.kt) y el bloqueo de bancos/gestores de contraseñas de [`PilotRules.kt`](../android/src-tauri/gen/android/app/src/main/java/com/ultron/phone/PilotRules.kt).
- [ ] **`android/.../com/ultron/phone/AxisToolsPlugin.kt`** + registro en `src-tauri/src/lib.rs`, `src-tauri/build.rs` y `capabilities/default.json` (`"axistools:default"`).
- [ ] **`frontend/src/lib/axisTools.ts`** + tarjetas interactivas de aprobación en [`AxisChatView.tsx`](../frontend/src/components/AxisChatView.tsx) (botones *Permitir una vez* / *Permitir en esta tarea* / *Rechazar*).
