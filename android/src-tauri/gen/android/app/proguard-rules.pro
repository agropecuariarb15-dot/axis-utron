# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# If your project uses WebView with JS, uncomment the following
# and specify the fully qualified class name to the JavaScript interface
# class:
#-keepclassmembers class fqcn.of.javascript.interface.for.webview {
#   public *;
#}

# Uncomment this to preserve the line number information for
# debugging stack traces.
#-keepattributes SourceFile,LineNumberTable

# If you keep the line number information, uncomment this to
# hide the original source file name.
#-renamesourcefileattribute SourceFile
# Gemma: its native code looks these classes up by name.
-keep class com.google.ai.edge.litertlm.** { *; }
# Keep AXIS Tauri plugins, InvokeArg models, Workers, Receivers, and Android services intact in release builds.
-keep class com.ultron.phone.** { *; }
# Fix R8 full-mode stripping of WorkManager's internal Room WorkDatabase_Impl.<init>() and Startup Initializers.
-keep class androidx.work.** { *; }
-keep class androidx.room.** { *; }
-keep class androidx.sqlite.** { *; }
-keep class androidx.startup.** { *; }
-keep class * extends androidx.room.RoomDatabase { <init>(...); }
-keep class * extends androidx.work.ListenableWorker { <init>(...); }
-keep class * implements androidx.startup.Initializer { <init>(...); }
-keep class androidx.work.impl.WorkDatabase_Impl { *; }
-dontwarn okhttp3.**
-dontwarn okio.**

