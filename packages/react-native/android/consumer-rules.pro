# Channels.kt finds these by name.
-keepclassmembernames class androidx.media3.exoplayer.audio.MediaCodecAudioRenderer { androidx.media3.exoplayer.audio.AudioSink audioSink; }
-keepclassmembernames class androidx.media3.exoplayer.audio.DefaultAudioSink { androidx.media3.common.audio.AudioProcessorChain audioProcessorChain; }
-keepclassmembernames class androidx.media3.exoplayer.audio.DefaultAudioSink$DefaultAudioProcessorChain { androidx.media3.common.audio.AudioProcessor[] audioProcessors; }
