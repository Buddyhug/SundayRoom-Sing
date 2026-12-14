karaoke-mvp Local Media Library (songs/)
========================================

Drop your own karaoke audio or video files right into this folder!

Supported formats:
  - Audio : .mp3, .wav, .ogg, .m4a, .flac
  - Video : .mp4, .webm, .mkv (plays directly on the TV Host Stage!)
  - Lyrics: .lrc (name it the exact same as the audio/video file to auto-pair!)

Recommended filename format:
  Artist - Song Title.mp3
  Artist - Song Title.lrc

Example:
  Queen - Dont Stop Me Now.mp3
  Queen - Dont Stop Me Now.lrc

After adding files, click "Rescan songs/" on the TV Host Stage (no server restart needed!).
To point to an existing music folder elsewhere on your PC, set the SONGS_DIR environment variable:
  set SONGS_DIR=D:\MyKaraokeLibrary
