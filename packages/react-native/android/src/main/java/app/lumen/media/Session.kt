package app.lumen.media

import android.content.Intent
import android.os.Looper
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.ForwardingSimpleBasePlayer
import androidx.media3.common.Player
import androidx.media3.common.SimpleBasePlayer
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import app.lumen.volume.R
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture

/** What the notification and the lock screen say about the video. */
data class Shown(val title: String, val artist: String, val artwork: String, val uri: String, val next: Boolean, val previous: Boolean, val step: Int, val stepBack: Int, /** For the widget. '' for what nobody else should see. */ val key: String = "", val liked: Boolean? = null, val sleepAt: Long? = null)

private val NEXT = intArrayOf(Player.COMMAND_SEEK_TO_NEXT, Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM)
private val PREVIOUS = intArrayOf(Player.COMMAND_SEEK_TO_PREVIOUS, Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM)

private fun Player.Commands.with(shown: Shown?): Player.Commands = buildUpon()
  .apply {
    for (c in NEXT) if (shown?.next == true) add(c) else remove(c)
    for (c in PREVIOUS) if (shown?.previous == true) add(c) else remove(c)
  }.build()

private fun commandOf(seek: Int) = when (seek) { in NEXT -> "next"; in PREVIOUS -> "previous"; else -> null }

/** The player on the phone. The list of videos lives in JavaScript, so next and previous are passed on to it. */
@OptIn(UnstableApi::class)
class LocalPlayer(val exo: ExoPlayer, private val command: (String) -> Unit) : ForwardingSimpleBasePlayer(exo) {
  var shown: Shown? = null
  var metadata: MediaMetadata = MediaMetadata.EMPTY

  fun refresh() = invalidateState()

  override fun getState(): State {
    val state = super.getState()
    val step = (shown?.step ?: 10) * 1000L
    val stepBack = (shown?.stepBack ?: 10) * 1000L
    return state.buildUpon()
      .setAvailableCommands(state.availableCommands.with(shown))
      .setSeekBackIncrementMs(stepBack).setSeekForwardIncrementMs(step)
      .setPlaylist(state.timeline, state.currentTracks, metadata)
      .build()
  }

  override fun handleSeek(mediaItemIndex: Int, positionMs: Long, seekCommand: Int): ListenableFuture<*> {
    commandOf(seekCommand)?.let { command(it); return Futures.immediateVoidFuture() }
    if (positionMs != C.TIME_UNSET) exo.seekTo(positionMs)
    return Futures.immediateVoidFuture()
  }
}

/** The same buttons while a TV plays the video. */
@OptIn(UnstableApi::class)
class RemotePlayer(private val caster: Caster, private val command: (String) -> Unit) : SimpleBasePlayer(Looper.getMainLooper()) {
  var shown: Shown? = null
  var metadata: MediaMetadata = MediaMetadata.EMPTY

  fun refresh() = invalidateState()

  override fun getState(): State {
    val r = caster.remote
    val commands = Player.Commands.Builder().addAll(
      Player.COMMAND_PLAY_PAUSE, Player.COMMAND_SEEK_BACK, Player.COMMAND_SEEK_FORWARD, Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM,
      Player.COMMAND_GET_CURRENT_MEDIA_ITEM, Player.COMMAND_GET_TIMELINE, Player.COMMAND_GET_METADATA, Player.COMMAND_STOP, Player.COMMAND_RELEASE
    ).build().with(shown)
    val step = (shown?.step ?: 10) * 1000L
    val stepBack = (shown?.stepBack ?: 10) * 1000L
    val at = (r.time * 1000).toLong()
    val moving = !r.paused && !r.waiting
    return State.Builder()
      .setAvailableCommands(commands)
      .setPlayWhenReady(!r.paused, Player.PLAY_WHEN_READY_CHANGE_REASON_REMOTE)
      .setPlaybackState(if (r.waiting) Player.STATE_BUFFERING else Player.STATE_READY)
      .setSeekBackIncrementMs(stepBack).setSeekForwardIncrementMs(step)
      .setPlaylist(
        listOf(
          MediaItemData.Builder("cast")
            .setMediaItem(MediaItem.Builder().setMediaId("cast").setMediaMetadata(metadata).build())
            .setMediaMetadata(metadata)
            .setIsSeekable(true)
            .setDurationUs(if (r.duration > 0) (r.duration * 1_000_000).toLong() else C.TIME_UNSET)
            .build()
        )
      )
      .setContentPositionMs(if (moving) PositionSupplier.getExtrapolating(at, 1f) else PositionSupplier.getConstant(at))
      .build()
  }

  override fun handleSetPlayWhenReady(playWhenReady: Boolean): ListenableFuture<*> {
    if (playWhenReady) caster.play() else caster.pause()
    return Futures.immediateVoidFuture()
  }

  override fun handleSeek(mediaItemIndex: Int, positionMs: Long, seekCommand: Int): ListenableFuture<*> {
    val name = commandOf(seekCommand)
    if (name != null) command(name) else if (positionMs != C.TIME_UNSET) caster.seek(positionMs / 1000.0)
    return Futures.immediateVoidFuture()
  }

  override fun handleStop(): ListenableFuture<*> { caster.disconnect(); return Futures.immediateVoidFuture() }
  override fun handleRelease(): ListenableFuture<*> = Futures.immediateVoidFuture()
}

/** Keeps the app alive while it plays out of sight, and shows the notification. */
@OptIn(UnstableApi::class)
class PlaybackService : MediaSessionService() {
  override fun onCreate() {
    super.onCreate()
    setMediaNotificationProvider(DefaultMediaNotificationProvider(this).apply { setSmallIcon(R.drawable.lumen_play) })
    running = this
    session?.let { addSession(it) }
  }

  override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? = session

  /** Swiping the app away ends the film too. */
  override fun onTaskRemoved(rootIntent: Intent?) {
    LumenWidget.show(this, null)
    pauseAllPlayersAndStopSelf()
  }

  override fun onDestroy() {
    running = null
    super.onDestroy()
  }

  companion object {
    var session: MediaSession? = null
    var running: PlaybackService? = null
  }
}
