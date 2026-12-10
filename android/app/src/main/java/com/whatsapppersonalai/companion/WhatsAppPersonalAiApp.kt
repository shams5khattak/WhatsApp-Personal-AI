package com.whatsapppersonalai.companion

import android.app.Application
import com.google.firebase.FirebaseApp

class WhatsAppPersonalAiApp : Application() {
    override fun onCreate() {
        super.onCreate()
        runCatching { FirebaseApp.initializeApp(this) }
    }
}
