import 'dart:io';

import 'package:video_player/video_player.dart';

VideoPlayerController openFile(String path, VideoPlayerOptions options, VideoViewType view) =>
    VideoPlayerController.file(File(path), videoPlayerOptions: options, viewType: view);
