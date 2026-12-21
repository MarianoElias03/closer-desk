package app.closerdesk

import android.content.Context

/** Where Closer Desk is and who you're signed in as. The token is the session from /api/auth/login. */
class Prefs(context: Context) {
    private val sp = context.getSharedPreferences("closer", Context.MODE_PRIVATE)

    /** Closer Desk's address. Always the hosted one; only a debug build (testing) can point elsewhere. */
    var server: String
        get() = (if (BuildConfig.DEBUG) sp.getString("server", null)?.takeIf { it.isNotBlank() } else null) ?: BuildConfig.DEFAULT_SERVER
        set(v) = sp.edit().putString("server", v.trim().trimEnd('/')).apply()
    var token: String?
        get() = sp.getString("token", null)
        set(v) = sp.edit().putString("token", v).apply()
    var username: String?
        get() = sp.getString("username", null)
        set(v) = sp.edit().putString("username", v).apply()
    /** Show the floating card for calls with leads (you can turn it off in Setup). */
    var overlayOn: Boolean
        get() = sp.getBoolean("overlay", true)
        set(v) = sp.edit().putBoolean("overlay", v).apply()

    /** This phone's Firebase token, once Closer Desk has it (dropped again on sign-out). */
    var pushToken: String?
        get() = sp.getString("push_token", null)
        set(v) = sp.edit().putString("push_token", v).apply()

    val signedIn get() = !token.isNullOrBlank()
    fun signOut() = sp.edit().remove("token").remove("username").apply()
}
