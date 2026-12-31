import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

fun props(name: String): Properties = Properties().apply {
    val f = rootProject.file(name)
    if (f.exists()) f.inputStream().use { load(it) }
}
val fb = props("firebase.properties")
val ks = props("keystore.properties")

android {
    namespace = "com.dreamcomfort.admin"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.dreamcomfort.adminapp"
        minSdk = 24
        targetSdk = 35
        versionCode = 5
        versionName = "1.4"
        buildConfigField("String", "BASE_URL", "\"https://www.dreamcomfortbd.com\"")
        // Firebase (push). Empty = the app works, just without push notifications.
        buildConfigField("String", "FB_APP_ID", "\"${fb.getProperty("appId", "")}\"")
        buildConfigField("String", "FB_API_KEY", "\"${fb.getProperty("apiKey", "")}\"")
        buildConfigField("String", "FB_PROJECT_ID", "\"${fb.getProperty("projectId", "")}\"")
        buildConfigField("String", "FB_SENDER_ID", "\"${fb.getProperty("senderId", "")}\"")
    }

    signingConfigs {
        if (ks.getProperty("storeFile") != null) {
            create("release") {
                storeFile = rootProject.file(ks.getProperty("storeFile"))
                storePassword = ks.getProperty("storePassword")
                keyAlias = ks.getProperty("keyAlias")
                keyPassword = ks.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfigs.findByName("release")?.let { signingConfig = it }
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures { buildConfig = true }
    packaging { resources.excludes += "/META-INF/{AL2.0,LGPL2.1}" }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.fragment:fragment-ktx:1.8.5") // firebase pulls an old one; ActivityResult needs 1.3+
    implementation("androidx.core:core-splashscreen:1.0.1")
    implementation("com.google.firebase:firebase-messaging:24.1.0")
}
