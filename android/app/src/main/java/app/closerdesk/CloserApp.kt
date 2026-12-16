package app.closerdesk

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager

class CloserApp : Application() {
    lateinit var prefs: Prefs
    lateinit var api: Api
    lateinit var directory: Directory

    override fun onCreate() {
        super.onCreate()
        instance = this
        prefs = Prefs(this)
        api = Api(prefs)
        directory = Directory(this, api)
        getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(CHANNEL_CALLS, "After a call", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "Log the outcome of a call with a lead"
            }
        )
        getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(CHANNEL_UPDATES, "Updates", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "Bookings, pre-call forms, reviews of your calls, team posts and reminders"
            }
        )
    }

    companion object {
        const val CHANNEL_CALLS = "calls"
        const val CHANNEL_UPDATES = "updates"
        lateinit var instance: CloserApp
    }
}
