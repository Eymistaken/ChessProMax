import java.util.Properties
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("rust")
}

val tauriProperties = Properties().apply {
    val propFile = file("tauri.properties")
    if (propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}

// Version name comes from package.json (tauri.conf.json points "version" there);
// the version code is derived from it: 1.2.3 -> 10203 (minor and patch < 100).
val appVersionName: String = tauriProperties.getProperty("tauri.android.versionName", "1.0.0")

fun versionCodeOf(version: String): Int {
    val parts = version.substringBefore('-').substringBefore('+').split('.')
        .map { it.toIntOrNull() ?: throw GradleException("Bad version '$version'") }
    val (major, minor, patch) = (parts + listOf(0, 0, 0)).take(3)
    if (minor > 99 || patch > 99) throw GradleException("Version '$version': minor and patch must be < 100")
    return major * 10000 + minor * 100 + patch
}

// Release signing. Never put keystores or passwords in this repository.
//  1. Environment (CI): ANDROID_KEYSTORE_PATH, ANDROID_KEYSTORE_PASSWORD,
//     ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD.
//  2. Otherwise a keystore.properties file (keys: storeFile, storePassword,
//     keyAlias, keyPassword) at $ANDROID_KEYSTORE_PROPERTIES,
//     ~/.config/chesspromax-android/keystore.properties or keys/android/ in
//     the project (a folder git ignores; the repository is public).
// Without either, release builds are left unsigned.
data class ReleaseKey(val storeFile: File, val storePassword: String, val keyAlias: String, val keyPassword: String)

fun releaseKey(): ReleaseKey? {
    fun env(name: String): String? = System.getenv(name)?.takeIf { it.isNotBlank() }
    env("ANDROID_KEYSTORE_PATH")?.let { path ->
        fun required(name: String) = env(name) ?: throw GradleException("ANDROID_KEYSTORE_PATH is set but $name is missing")
        return ReleaseKey(
            File(path),
            required("ANDROID_KEYSTORE_PASSWORD"),
            required("ANDROID_KEY_ALIAS"),
            required("ANDROID_KEY_PASSWORD"),
        )
    }
    val propsFile = env("ANDROID_KEYSTORE_PROPERTIES")?.let { File(it) }
        ?: listOf(
            File("${System.getProperty("user.home")}/.config/chesspromax-android/keystore.properties"),
            rootProject.projectDir.resolve("../../../keys/android/keystore.properties").normalize(),
        ).firstOrNull { it.isFile }
        ?: return null
    if (!propsFile.isFile) return null
    val props = Properties().apply { propsFile.inputStream().use { load(it) } }
    fun required(key: String) = props.getProperty(key)?.takeIf { it.isNotBlank() }
        ?: throw GradleException("$propsFile has no '$key'")
    val store = File(required("storeFile")).let { if (it.isAbsolute) it else File(propsFile.parentFile, it.path) }
    return ReleaseKey(store, required("storePassword"), required("keyAlias"), required("keyPassword"))
}

val signingKey: ReleaseKey? = releaseKey()

android {
    compileSdk = 37
    namespace = "app.chesspromax.game"
    defaultConfig {
        manifestPlaceholders["usesCleartextTraffic"] = "false"
        applicationId = "app.chesspromax.game"
        minSdk = 24
        targetSdk = 37
        versionCode = versionCodeOf(appVersionName)
        versionName = appVersionName
    }
    signingConfigs {
        signingKey?.let { key ->
            create("release") {
                storeFile = key.storeFile
                storePassword = key.storePassword
                keyAlias = key.keyAlias
                keyPassword = key.keyPassword
                enableV2Signing = true
                enableV3Signing = true
            }
        }
    }
    buildTypes {
        getByName("debug") {
            manifestPlaceholders["usesCleartextTraffic"] = "true"
            isDebuggable = true
            isJniDebuggable = true
            isMinifyEnabled = false
            packaging {
                jniLibs.keepDebugSymbols.add("*/arm64-v8a/*.so")
                jniLibs.keepDebugSymbols.add("*/armeabi-v7a/*.so")
                jniLibs.keepDebugSymbols.add("*/x86/*.so")
                jniLibs.keepDebugSymbols.add("*/x86_64/*.so")
            }
        }
        getByName("release") {
            if (signingKey != null) {
                signingConfig = signingConfigs.getByName("release")
            } else {
                logger.warn("ChessProMax: no release signing key configured, the release APK will be unsigned")
            }
            optimization {
               enable = true
            }
            proguardFiles(
                *fileTree(".") {
                  include("**/*.pro")
                  exclude("build/**")
                }.files.toTypedArray()
            )
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_1_8
        targetCompatibility = JavaVersion.VERSION_1_8
    }
    buildFeatures {
        buildConfig = true
    }
}

kotlin {
    compilerOptions {
        jvmTarget = JvmTarget.JVM_1_8
    }
}

rust {
    rootDirRel = "../../../"
}

dependencies {
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("androidx.appcompat:appcompat:1.7.1")
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.lifecycle:lifecycle-process:2.10.0")
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test.ext:junit:1.1.4")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.5.0")
}

apply(from = file("tauri.build.gradle.kts"))
