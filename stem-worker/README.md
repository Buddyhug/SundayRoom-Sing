# Audio Stem Separation Worker (`stem-worker`)

Powers the **Separate Stems (Demucs / DSP)** button and real **Vocal Assist** slider on the TV Host Stage.

## How It Works
- **Zero-Install Mode (Default):** Works immediately with standard Python 3 on stereo `.wav` files (and `.mp3`/`.m4a`/`.ogg` if `ffmpeg` is on PATH) using bass-preserving Mid-Side vocal isolation (`vocals.wav` + `instrumental.wav`).
- **Studio AI Mode (Optional Demucs Upgrade):** Install Meta's Demucs neural model on your Windows PC for studio-grade AI vocal removal:
  ```bash
  pip install -r stem-worker/requirements.txt
  ```
  `separate.py` detects `demucs` automatically and switches from `mid-side-dsp` to `demucs` (`htdemucs` two-stem vocal model) with no config changes needed.
