plugins {
    id("com.android.application")
}

android {
    namespace = "com.buddyhug.sundayroomsing.tv"
    compileSdk = 37

    defaultConfig {
        applicationId = "com.buddyhug.sundayroomsing.tv"
        minSdk = 23
        targetSdk = 37
        versionCode = 1
        versionName = "0.1.0"
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
}
