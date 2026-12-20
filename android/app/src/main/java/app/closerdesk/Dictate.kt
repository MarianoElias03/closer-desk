package app.closerdesk

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.speech.RecognizerIntent
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource

/**
 * A mic button for a note box: opens the phone's speech-to-text and hands back what was said, which the
 * caller adds to the note. Uses the system speech recogniser, so no microphone permission is needed here.
 */
@Composable
fun DictateButton(onText: (String) -> Unit) {
    val ctx = LocalContext.current
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        if (r.resultCode == Activity.RESULT_OK) {
            r.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()?.takeIf { it.isNotBlank() }?.let(onText)
        }
    }
    IconButton(onClick = {
        val i = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_PROMPT, "Say your note")
        try {
            launcher.launch(i)
        } catch (e: ActivityNotFoundException) {
            Toast.makeText(ctx, "This phone has no speech-to-text app", Toast.LENGTH_SHORT).show()
        }
    }) {
        Icon(painterResource(R.drawable.ic_mic), contentDescription = "Dictate")
    }
}

/** Add dictated words to a note, with a space between and a capital at the start of a sentence. */
fun addDictated(note: String, said: String): String {
    val s = said.trim()
    if (s.isEmpty()) return note
    val start = note.isBlank() || note.trimEnd().endsWith('.') || note.trimEnd().endsWith('!') || note.trimEnd().endsWith('?')
    val words = if (start) s.replaceFirstChar { it.uppercase() } else s
    return if (note.isBlank()) words else note.trimEnd() + " " + words
}
