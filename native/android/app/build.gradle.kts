import java.net.URI

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val rimBaseUrl = providers.gradleProperty("RIM_BASE_URL")
    .orElse("https://dikijkot965-cpu.github.io/Rim/")
    .get()
val parsedRimUrl = URI(rimBaseUrl)
require(parsedRimUrl.scheme == "https" && !parsedRimUrl.host.isNullOrBlank() && parsedRimUrl.userInfo == null) {
    "RIM_BASE_URL must be an HTTPS URL without embedded credentials."
}
val escapedRimUrl = rimBaseUrl.replace("\\", "\\\\").replace("\"", "\\\"")

android {
    namespace = "app.rim.android"
    compileSdk = 35
    defaultConfig {
        applicationId = "app.rim.android"
        minSdk = 26
        targetSdk = 35
        versionCode = 2
        versionName = "4.1.8-android.4"
        buildConfigField("String", "RIM_BASE_URL", "\"$escapedRimUrl\"")
    }
    buildFeatures { buildConfig = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}
dependencies { implementation("androidx.webkit:webkit:1.12.1") }
