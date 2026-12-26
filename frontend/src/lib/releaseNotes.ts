/**
 * What changed in each version of the phone app, newest first. It ships inside the app, so
 * "What's new" works without internet. A test fails when the app's version has no notes here.
 */
export type Notes = { version: string; items: [title: string, text: string][] };

export const NOTES: Notes[] = [
  {
    version: '3.2.0',
    items: [
      ['Google Search Grounding real con Gemini', 'Cuando tienes tu llave gratuita de Google Gemini, fastSearch llama al endpoint nativo generateContent con tools: google_search para traer restaurantes, direcciones y datos reales verificados con fuentes [1] [2].'],
      ['Tema Azul Eléctrico global (#00b4ff)', 'Cambiado el acento principal de rojo a azul eléctrico en el orbe neuronal 3D, botones, tema por defecto y Chat Pro.'],
      ['IA y llaves en español', 'Traducido el texto principal de la pantalla de proveedores de IA al español.'],
    ],
  },
  {
    version: '3.1.0',
    items: [
      ['Motor de búsqueda estilo Vane', 'Soporte para SearxNG JSON opcional, 3 modos de búsqueda (Rápido, Balanceado y Profundo), búsqueda por dominio, citas numeradas [1] [2] y reglas estrictas anti-alucinación.'],
      ['Exportar respuestas como documento', 'Botón directo en cada respuesta del chat para descargar/guardar el contenido como archivo .md en el teléfono.'],
      ['Utilidades rápidas Vane', 'Nuevo módulo vaneFeatures.ts con sugerencias de seguimiento y calculadora instantánea local (sin feed Descubrir/Noticias).'],
    ],
  },
  {
    version: '3.0.0',
    items: [
      ['AXIS v3.0.0 · Sala de Control y Watchdog', 'Consola de eventos y errores tipo código dentro de Ajustes con botón Copiar por línea y Copiar todo para diagnóstico inmediato.'],
      ['Pantalla principal y Chat Pro pulidos', 'Puntito verde/rojo integrado antes de la A de AXIS y después del selector AXIS Auto de abajo; sin botón duplicado, sin subtítulo innecesario y con botón de Ajustes en el chat.'],
      ['Botón Live conectado', 'El botón Live de la pantalla principal ahora activa la vista del humanoide que sí funciona.'],
    ],
  },
  {
    version: '2.4.0',
    items: [
      ['Chat Pro estilo Antigravity', 'Paleta obsidiana/grafito limpia, iconos de acción compactos con hora inline, compositor de 2 filas con selector de modelo integrado y cajón lateral de 3 pestañas.'],
      ['AXIS Live sin bloqueos', 'Watchdog de 8 segundos con respaldo automático y reporte exacto de errores HTTP/WebSocket.'],
      ['Fases 1 a 3 incluidas', 'Bucle agéntico silencioso de 2 pasadas, Calendario nativo en Android, Google Workspace con 1 sola autorización y conector opcional Obscura remoto.'],
    ],
  },
  {
    version: '2.3.1',
    items: [
      ['AXIS Live sin bloqueos', 'Añadido watchdog de 8 segundos con respaldo automático y reporte exacto de errores HTTP/WebSocket para que nunca se quede pegado en "Conectando AXIS Live...".'],
    ],
  },
  {
    version: '2.3.0',
    items: [
      ['Bucle agéntico silencioso (Fase 1)', 'Las herramientas se ejecutan en silencio y sus resultados vuelven al modelo en una 2ª pasada interna: cero cuadros crudos ni etiquetas técnicas dentro del chat.'],
      ['Calendario nativo en Android', 'AXIS ahora puede abrir el calendario nativo (Intent.ACTION_INSERT) con el evento prellenado.'],
      ['Google Workspace con 1 sola autorización (Fase 2)', 'Pestaña simplificada con un solo token para Drive, Gmail, Calendar, Docs, Sheets y Slides; opciones avanzadas ocultas en un desplegable.'],
      ['Conector opcional Obscura remoto (Fase 3)', 'Soporte ligero para delegar scraping con JS pesado a un servidor Obscura remoto sin añadir peso al APK.'],
    ],
  },
  {
    version: '2.2.0',
    items: [
      ['Extractor web HTML a Markdown limpio (estilo Obscura)', 'Actualizado AxisWebResearcher para eliminar menús, encabezados, pies de página, formularios, scripts y anuncios, conservando títulos (#), listas (-) y citas (>) en Markdown limpio con menos tokens y cero peso extra en el APK.'],
    ],
  },
  {
    version: '2.1.0',
    items: [
      ['Búsqueda web en milisegundos (en paralelo)', 'Nuevo enrutador directo fastSearch.ts que detecta "busca...", "investiga...", "noticias de..." y lanza en paralelo Wikipedia REST, Wikipedia Search y DuckDuckGo JSON (el primero en responder gana en ~150-400 ms).'],
      ['Respuesta inmediata en el primer turno', 'Los resultados web llegan listos al modelo antes de responder, evitando que AXIS diga "Voy a buscar..." sin mostrar resultados. Respeta el bombillo verde/rojo de Internet y conserva el prefijo cacheable.'],
    ],
  },
  {
    version: '2.0.3',
    items: [
      ['Prefijo cacheable (Cache Cleaner)', 'Reordenado el prompt maestro para mantener reglas, herramientas y MEMORY.md como bloque fijo al inicio, dejando telemetría, FTS y hechos variables al final para acelerar respuestas y ahorrar tokens.'],
    ],
  },
  {
    version: '2.0.2',
    items: [
      ['AXIS Live actualizado (Gemini Live)', 'Modelos actualizados a gemini-2.5-flash-native-audio-preview-09-2025 con respaldo automático a gemini-2.0-flash-exp.'],
      ['Cámara y Chat juntos abajo (más pequeños)', 'El icono de Chat se movió junto al de Cámara en la barra inferior en tamaño compacto para un encabezado más limpio.'],
      ['Chat Pro sin bolsas verdes', 'Se quitaron las tarjetas verdes de memoria FTS y guardado para mostrar una conversación limpia sin anexos; el modelo ya no expone etiquetas internas.'],
    ],
  },
  {
    version: '2.0.1',
    items: [
      ['Puntito verde/rojo discreto en esquina', 'Se eliminó la píldora flotante que tapaba los iconos del encabezado y de la cámara; ahora es solo un botón de punto verde/rojo sin texto.'],
      ['Única voz fluida de hombre (AXIS Natural)', 'Se limpió la librería de voces para dejar una sola voz masculina natural y fluida del modelo, sin efectos robóticos.'],
      ['Barra principal limpia (Auto y Live)', 'Se quitó el botón Guía de la pantalla principal para una interfaz más limpia y directa.'],
      ['Cámara Visión IA en español', 'Los botones rápidos de la cámara ahora están en español (¿Qué es esto?, Traducir, Calorías).'],
    ],
  },
  {
    version: '2.0.0',
    items: [
      ['Nueva intro oficial de dragonFly Systems', 'Pantalla de entrada animada con el nuevo logo de dragonFly Systems (Eduardo Pecchio · Solo para Android) que se abre al instante o al tocar.'],
      ['Centro de Control unificado', 'Reemplaza el asistente largo de HyperOS por una sola vista limpia con bombillo global de Internet, carpeta de archivos del usuario, voz nativa AXIS Live, seguridad HITL y accesos directos bajo demanda.'],
      ['Bombillo Verde / Rojo de Internet', 'Control maestro Online / Offline visible en la pantalla principal: verde permite nube, Google Workspace y búsqueda web; rojo mantiene todo en modo local privado.'],
      ['Acceso fácil a Google Workspace', 'Tarjeta unificada con acceso rápido a Drive, Gmail, Calendar, Docs, Sheets y Slides, protegida automáticamente por el bombillo de Internet.'],
    ],
  },
  {
    version: '1.6.1',
    items: [
      ['Guía amigable de permisos en HyperOS 4.0', 'Los pasos 1 y 2 ahora explican claramente qué buscar en Info. de la aplicación y en Accesibilidad (pestaña General → Apps descargadas → AXIS Control) sin confundirte con TalkBack ni otros botones.'],
      ['Salto directo a AXIS Control', 'El botón de Accesibilidad intenta abrir y resaltar directamente el interruptor de AXIS Control dentro de los ajustes de Android/HyperOS.'],
    ],
  },
  {
    version: '1.6.0',
    items: [
      ['Arreglo del cierre al abrir (v1.5.0)', 'La compilación release eliminaba por error el constructor interno de la base de datos de WorkManager y la app se cerraba al iniciar. Ahora queda protegido y verificado dentro del APK.'],
      ['Rutinas proactivas', 'AXIS crea tareas diarias, semanales, por intervalo o de una sola vez que se ejecutan en segundo plano, sobreviven al reinicio del teléfono, te notifican el resultado y quedan registradas en MEMORY.md.'],
      ['Workspace seguro y habilidades SKILL.md', 'AXIS crea, edita y lee archivos en Axis_AI_Memory/workspace/ con protección de rutas y cuota de 50 MB, exporta a Documents/ y carga habilidades declarativas skills/*/SKILL.md.'],
      ['Investigación web protegida', 'Búsqueda multi-motor (DuckDuckGo, Bing, Wikipedia), lectura limpia de páginas con protección SSRF, paginación para no saturar el contexto y vallado anti-inyección.'],
      ['Aprobación humana para acciones sensibles', 'Tarjetas Permitir una vez, Permitir en esta tarea o Rechazar; modos Estricto, Auto y Libre que solo tú controlas; pagos y apps bancarias siempre preguntan.'],
      ['Panel Rutinas en el Chat Pro', 'Nueva pestaña para ver, ejecutar, pausar o borrar rutinas, revisar ejecuciones recientes, abrir archivos del workspace y ver habilidades instaladas.'],
    ],
  },
  {
    version: '1.5.0',
    items: [
      ['Chat Pro completo (estilo Open WebUI, LobeChat y LibreChat)', 'Ventana de chat a pantalla completa con barra de entrada integrada, Markdown completo, bloques de código copiables, tablas, fórmulas LaTeX, razonamiento colapsable, adjuntos de imágenes o archivos, selector dinámico de modelo y acciones por mensaje (Copiar, Escuchar, Regenerar).'],
      ['Memoria persistente de 3 niveles (Cero Olvidos)', 'Motor nativo Kotlin con SQLite FTS4, archivo maestro MEMORY.md editable, historiales automáticos por sesión con cabecera YAML en historiales/YYYY-MM/, búsqueda global instantánea y guardado automático de recuerdos durante la conversación.'],
      ['Respaldo local inmediato y Google Drive Sync', 'Exportación en un toque a Documents/Axis_AI_Memory/ y sincronización automática en segundo plano (WorkManager) hacia /Axis_AI_Memory/ en Google Drive REST v3 con restauración de MEMORY.md.'],
      ['Compilación automatizada en GitHub Actions', 'Workflow CI/CD incluido para compilar y publicar APKs Android directamente desde GitHub sin depender de cable USB.'],
    ],
  },
  {
    version: '1.4.0',
    items: [
      ['AXIS unificado (Open-Axis por Eduardo Pecchio)', 'Un solo agente limpio y exclusivo para Android: habla, abre la cámara automáticamente cuando le pides ver o leer algo, te guía visualmente y controla tus apps o HyperOS 4.0 sin personalidades divididas ni menús de PC.'],
      ['AXIS Live con voz realista en tiempo real', 'Conversación fluida full-duplex con Google Gemini Live y OpenAI Realtime, cancelación de eco por hardware, interrupción instantánea y herramientas nativas de Android en vivo.'],
      ['Modo Guía visual y navegación en 1 ms', 'Anillo luminoso con puntero flotante que señala exactamente dónde tocar sin pulsar nada, confirmación flotante antes de acciones sensibles y comandos instantáneos ("baja un poco", "otra vez").'],
      ['Privacidad bancaria y AXIS Doctor', 'Bloqueo automático de capturas en bancos y gestores de contraseñas, ocultación de texto escrito en logs y diagnóstico completo de HyperOS 4.0 en un toque.'],
    ],
  },
  {
    version: '1.3.0',
    items: [
      ['Fixed microphone speech recognition on HyperOS 4.0', 'Explicit speech engine selection that never binds our own assistant stub, normalizes Spanish locales, captures partial speech, and automatically falls back to Android on-device offline recognition on network errors.'],
      ['AXIS Pro fully unlocked natively', 'Removed donation and supporter key popups with full HyperOS 4.0 controls unified natively.'],
      ['Modern AI Voice Library with native streaming flow', '8 curated voice profiles (AXIS Natural, AXIS Neural, AXIS Prime, Nova Neural, Orion Pro, Aria Fluid, Sentinel Calm, and Ultra-Fast Native), device HD neural voice selector, studio warmth DSP, and optional 24 kHz OpenAI PCM streaming.'],
      ['Startup HyperOS 4.0 Approval Center', 'Guided first-run permission wizard covering microphone, camera, notifications, Restricted Settings, Accessibility AXIS Control, AutoStart, Battery, System Settings, DND, Notifications Access, and Default Digital Assistant.'],
    ],
  },
  {
    version: '1.2.1',
    items: [
      ['Authentic Ultron metallic voice on Android', 'Ported OpenUltron’s deep metallic DSP engine (118 Hz comb mask resonance, 21 ms voice layering, 260 Hz sub-bass, and 46 Hz ring modulation) directly to Android offline, with Spanish male voice selection and a Test Ultron voice button in Settings.'],
      ['Accurate Android local model awareness', 'Fixed the standalone Android prompt so Ultron knows it runs natively on your phone with optional offline Gemma 4 E2B (Settings, AI and keys) rather than PC OmniRoute.'],
      ['Axis Utron branding', 'Refined the single-line HyperOS Agent header and Axis Utron app identity.'],
    ],
  },
  {
    version: '1.2.0',
    items: [
      ['Personal Android System Agent (HyperOS 4.0)', 'Live Poco F8 Pro / Xiaomi HyperOS 4.0 telemetry, direct brightness, DND, ringer, screenshot, lock, Control Center tile, and persistent background service.'],
      ['OpenPhoneUse engine upgrades', 'EdgeGuard gesture protection, window occlusion awareness, clickable parent escalation, Android 13+ cache clearing, tap-to-focus typing, long-click, pinch zoom, visual touch marks, and screen keep-awake during Pilot runs.'],
      ['Default Digital Assistant and Notifications', 'Selectable as your Android system assistant (power-button launch) plus privacy-masked notification reader and cleaner.'],
      ['Bilingual Spanish and English', 'Instant offline system commands, safety guards, and voice settings in Spanish and English.'],
    ],
  },
  {
    version: '1.0.6',
    items: [
      ['Updates from inside the app', 'Ultron tells you when a new version is out and installs it when you say so. Look yourself in Settings, About and help.'],
      ['New Settings', 'Every topic has its own page. Your AI keys are under AI and keys.'],
      ['The voice you choose', 'Male or female now also applies when Ultron speaks with your phone’s own voices.'],
      ['Your language', 'Ultron answers in the language you speak, English or Hindi.'],
      ['Your own look', 'The neural orb is the default. Choose another in Settings, Look and theme, or say “humanoid mode” and “orb mode”.'],
      ['A quicker Pilot', 'It opens the app you name at once and no longer waits for a busy AI at every step. It also swipes through video feeds and does every part of a longer request.'],
      ['Fixed', 'The humanoid no longer stays black on phones short of memory, and the chat never claims it took a picture or sent a message.'],
    ],
  },
  {
    version: '1.0.4',
    items: [
      ['Pilot works inside apps', 'It taps, scrolls and writes, and asks before it posts, sends, buys or deletes.'],
      ['Answers without your PC', 'Weather, news and web search.'],
      ['Memory', 'Say “Remember that I park on level 3”. Later ask “Where did I park?”'],
      ['Timers, alarms and reminders', 'They also work when your clock app only takes alarms.'],
    ],
  },
  {
    version: '1.0.3',
    items: [['Instant commands', 'Alarms, timers, music, volume, flashlight, calls and opening apps, without an AI key.']],
  },
  {
    version: '1.0.2',
    items: [
      ['Pilot', 'Tap the crosshair and say what to do. Ultron taps and types for you.'],
      ['Safer keys', 'Your AI keys are encrypted on the phone.'],
    ],
  },
  {
    version: '1.0.1',
    items: [['Ultron on your phone', 'Talk, type or show it something with the camera. On its own, or linked to your PC.']],
  },
];

const SEEN = 'ultron.notes.seen';

/** The notes to show once after an update. A first install has nothing to compare, so it gets none. */
export function unseenNotes(version: string): Notes | null {
  const mine = version.split('-')[0];
  if (!mine || localStorage.getItem(SEEN) === mine) return null;
  const usedBefore = localStorage.getItem(SEEN) || localStorage.getItem('ultron.setup') || localStorage.getItem('ultron.settings');
  const notes = NOTES.find((n) => n.version === mine);
  if (usedBefore && notes) return notes;
  notesSeen(mine);
  return null;
}
export const notesSeen = (version: string) => localStorage.setItem(SEEN, version.split('-')[0]);
