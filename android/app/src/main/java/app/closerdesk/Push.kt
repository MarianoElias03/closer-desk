package app.closerdesk

import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlin.coroutines.resume

/**
 * Notifications from Closer Desk (a booking, a pre-call form, a review of your call, team posts and
 * calls, reminders), through Firebase Cloud Messaging. The Firebase settings come from your Closer Desk
 * server (GET /api/app/push), so there's no google-services.json in the app: a server that isn't set up
 * for it simply sends none. The phone's token goes to the server when you sign in and is dropped when
 * you sign out.
 */
object Push {
    /** Register this phone with Firebase and tell Closer Desk (quietly does nothing if it isn't set up). */
    suspend fun setup(ctx: Context) {
        val app = CloserApp.instance
        if (!app.prefs.signedIn) return
        val cfg = runCatching { app.api.json.parseToJsonElement(app.api.get("/api/app/push")).jsonObject["firebase"]?.jsonObject }.getOrNull() ?: return
        fun s(k: String) = cfg[k]?.jsonPrimitive?.content.orEmpty()
        if (FirebaseApp.getApps(ctx).isEmpty()) {
            val options = FirebaseOptions.Builder()
                .setApiKey(s("apiKey"))
                .setApplicationId(s("appId"))
                .setProjectId(s("projectId"))
                .setGcmSenderId(s("senderId"))
                .build()
            runCatching { FirebaseApp.initializeApp(ctx.applicationContext, options) }.onFailure { return }
        }
        val token = suspendCancellableCoroutine<String?> { k ->
            FirebaseMessaging.getInstance().token.addOnCompleteListener { t -> k.resume(if (t.isSuccessful) t.result else null) }
        } ?: return
        send(token)
    }

    /** Tell Closer Desk this phone's token (also when Firebase hands out a new one). */
    suspend fun send(token: String) {
        val app = CloserApp.instance
        if (!app.prefs.signedIn) return
        val body = buildJsonObject {
            put("token", token)
            put("device", MainActivity.deviceName)
        }.toString()
        runCatching { app.api.post("/api/app/push", body) }.onSuccess { app.prefs.pushToken = token }
    }

    /** Signing out: this phone stops getting your notifications. */
    suspend fun unregister() {
        val app = CloserApp.instance
        val token = app.prefs.pushToken ?: return
        runCatching { app.api.delete("/api/app/push", buildJsonObject { put("token", token) }.toString()) }
        app.prefs.pushToken = null
        if (FirebaseApp.getApps(app).isNotEmpty()) runCatching { FirebaseMessaging.getInstance().deleteToken() }
    }

    /** Show one: tapping it opens that page in the app. */
    fun show(c: Context, title: String, body: String, url: String, tag: String) {
        val intent = Intent(c, MainActivity::class.java).putExtra("path", url.ifBlank { "/dashboard" })
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        val id = (tag.ifBlank { url + title }).hashCode()
        val pi = PendingIntent.getActivity(c, id, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val n = NotificationCompat.Builder(c, CloserApp.CHANNEL_UPDATES)
            .setSmallIcon(android.R.drawable.stat_notify_chat)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setContentIntent(pi)
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .build()
        runCatching { c.getSystemService(NotificationManager::class.java).notify(id, n) }
    }
}

/** Firebase hands messages (and new tokens) to this service, even when the app isn't open. */
class PushService : FirebaseMessagingService() {
    override fun onNewToken(token: String) {
        CoroutineScope(Dispatchers.IO).launch { Push.send(token) }
    }

    override fun onMessageReceived(m: RemoteMessage) {
        val d = m.data
        if (!CloserApp.instance.prefs.signedIn) return
        Push.show(applicationContext, d["title"] ?: "Closer Desk", d["body"].orEmpty(), d["url"].orEmpty(), d["tag"].orEmpty())
    }
}
