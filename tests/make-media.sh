#!/usr/bin/env bash
# Generates small test streams: MP4, WebM, and a multi-quality, multi-audio, subtitled HLS and DASH set.
set -euo pipefail
cd "$(dirname "$0")"; mkdir -p media/hls media/dash; cd media
ff() { ffmpeg -hide_banner -loglevel error -y "$@"; }
# A folder like one on a real disk: episodes, one with its own subtitles and a dubbed audio file.
if [ -f done ] && { [ ! -d show ] || [ ! -f thumb0.jpg ] || [ ! -f "Someone - Hello.mp3" ]; }; then rm done; fi
[ -f done ] && exit 0
V="testsrc2=s=1920x1080:r=24:d=40"
ff -f lavfi -i "$V" -f lavfi -i "sine=440:d=40" -f lavfi -i "sine=880:d=40" \
  -filter_complex "[0]split=3[a][b][c];[a]scale=1920:1080[v0];[b]scale=1280:720[v1];[c]scale=640:360[v2]" \
  -map "[v0]" -map "[v1]" -map "[v2]" -map 1:a -map 2:a \
  -c:v libx264 -preset ultrafast -pix_fmt yuv420p -g 48 -keyint_min 48 -sc_threshold 0 -b:v:0 4M -b:v:1 2M -b:v:2 600k -c:a aac -b:a 96k \
  -f hls -hls_time 4 -hls_playlist_type vod -hls_segment_type fmp4 -master_pl_name main.m3u8 \
  -var_stream_map "v:0,agroup:a v:1,agroup:a v:2,agroup:a a:0,agroup:a,language:en,name:English,default:yes a:1,agroup:a,language:fr,name:French" \
  -hls_segment_filename "hls/%v_%03d.m4s" hls/%v.m3u8
printf 'WEBVTT\n\n00:00:00.000 --> 00:00:20.000\nStream <i>subtitle</i>\n\n00:00:20.000 --> 00:00:40.000\nSecond line\n' > hls/en.vtt
printf '#EXTM3U\n#EXT-X-TARGETDURATION:40\n#EXT-X-VERSION:6\n#EXT-X-PLAYLIST-TYPE:VOD\n#EXTINF:40,\nen.vtt\n#EXT-X-ENDLIST\n' > hls/subs.m3u8
sed -i -E '/^#EXT-X-STREAM-INF/ s/$/,SUBTITLES="s"/; s/^#EXT-X-VERSION.*/&\n#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="s",NAME="English",LANGUAGE="en",AUTOSELECT=YES,URI="subs.m3u8"/' hls/main.m3u8
sed -i "s/NAME=\"audio_3\"/NAME=\"English\"/; s/NAME=\"audio_4\"/NAME=\"French\"/" hls/main.m3u8
ff -i hls/0.m3u8 -i hls/2.m3u8 -i hls/English.m3u8 -map 0:v -map 1:v -map 2:a -c copy -f dash -seg_duration 4 -adaptation_sets "id=0,streams=v id=1,streams=a" dash/main.mpd
ff -i hls/2.m3u8 -i hls/English.m3u8 -map 0:v -map 1:a -c copy -movflags +faststart clip.mp4
ff -i clip.mp4 -t 8 -c:v libvpx-vp9 -deadline realtime -cpu-used 8 -b:v 500k -c:a libopus clip.webm
printf '1\n00:00:01,000 --> 00:00:30,000\n<b>Local</b> subtitle\n' > clip.en.srt
ff -i clip.mp4 -vf "fps=1/5,scale=160:90,tile=4x2" -frames:v 1 sprite.jpg
{ echo WEBVTT; for i in 0 1 2 3 4 5 6 7; do printf '\n00:%02d.000 --> 00:%02d.000\nsprite.jpg#xywh=%d,%d,160,90\n' $((i*5)) $((i*5+5)) $(((i%4)*160)) $(((i/4)*90)); done; } > thumbs.vtt
printf 'not a video' > broken.mp4
i=0; for c in 0x24506b:0xc97b4a 0x1d3b2a:0xd9c27a 0x40264f:0xe07a5f 0x12355b:0x8fd3ff 0x5b2333:0xf4b266; do ff -f lavfi -i "gradients=s=480x270:c0=${c%:*}:c1=${c#*:}:n=2:d=1:seed=$i" -frames:v 1 thumb$i.jpg; i=$((i+1)); done
mkdir -p show/Extras; for i in 1 2 10; do cp clip.mp4 "show/Episode $i.mp4"; done; cp clip.mp4 show/Extras/Making.mp4; echo hello > show/notes.txt
ff -f lavfi -i sine=880:d=40 -c:a libmp3lame 'show/Episode 2.am.mp3'; cp clip.en.srt 'show/Episode 2.en.srt'
ff -f lavfi -i "sine=330:r=22050" -t 30 -b:a 24k "Someone - Hello.mp3"
touch done
