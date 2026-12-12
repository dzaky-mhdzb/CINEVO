import java.util.Properties

plugins {
    id("com.android.application")
}

// The release key lives outside the repository: a lost or leaked key means
// every installed copy has to be uninstalled before the next update. Point
// CINEVO_KEYSTORE_PROPERTIES at a file with storeFile, storePassword,
// keyAlias and keyPassword; by default it is ~/.cinevo/android/keystore.properties.
val keystoreFile = file(
    System.getenv("CINEVO_KEYSTORE_PROPERTIES")
        ?: "${System.getProperty("user.home")}/.cinevo/android/keystore.properties",
)
val keystore = Properties().apply {
    if (keystoreFile.isFile) {
        keystoreFile.inputStream().use { load(it) }
    }
}

android {
    namespace = "id.my.cinevo.app"
    compileSdk = 36

    defaultConfig {
        applicationId = "id.my.cinevo.app"
        // Android 7: the oldest TV boxes still in use whose WebView can be
        // updated far enough to run the site (Chrome 111).
        minSdk = 24
        targetSdk = 36
        // Bump both for every APK put on the server: the app compares
        // versionCode with /apk/version to offer the update.
        versionCode = 1
        versionName = "1.0.0"
        // The CINEVO server the app opens.
        buildConfigField("String", "BASE_URL", "\"https://cinevo.my.id/\"")
        manifestPlaceholders["cleartext"] = "false"
    }

    buildFeatures {
        buildConfig = true
    }

    signingConfigs {
        if (keystoreFile.isFile) {
            create("release") {
                storeFile = file(keystore.getProperty("storeFile"))
                storePassword = keystore.getProperty("storePassword")
                keyAlias = keystore.getProperty("keyAlias")
                keyPassword = keystore.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        // A debug build opens a server on this computer, reached through
        // `adb reverse tcp:<port> tcp:<port>` (an emulator or a phone on USB):
        // localhost counts as secure, so downloads and the service worker work
        // over plain http. `-Pcinevo.debugUrl=` picks another address.
        debug {
            applicationIdSuffix = ".debug"
            val debugUrl = (findProperty("cinevo.debugUrl") as String?) ?: "http://localhost:5173/"
            buildConfigField("String", "BASE_URL", "\"$debugUrl\"")
            manifestPlaceholders["cleartext"] = "true"
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.findByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
