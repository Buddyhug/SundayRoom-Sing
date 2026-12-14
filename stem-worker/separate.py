#!/usr/bin/env python3
"""
karaoke-mvp v10.0+ Audio Stem Separation Worker
-----------------------------------------------
Separates an input audio track into:
  - vocals.wav
  - instrumental.wav
  - meta.json

Engine priority:
  1. Demucs neural separation (if `demucs` is installed in Python/PATH)
  2. Built-in Mid-Side + Bass-Preserving DSP separation (zero-dependency fallback,
     uses ffmpeg automatically if input is MP3/OGG/M4A instead of WAV)
"""

import array
import json
import math
import os
import shutil
import subprocess
import sys
import tempfile
import wave


def run_demucs(input_path: str, out_dir: str) -> bool:
    demucs_bin = shutil.which("demucs")
    if not demucs_bin:
        return False

    tmp_out = tempfile.mkdtemp(prefix="karaoke-demucs-")
    try:
        cmd = [demucs_bin, "--two-stems=vocals", "-o", tmp_out, input_path]
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=600)
        if proc.returncode != 0:
            return False

        vocals_src = None
        inst_src = None
        for root, _, files in os.walk(tmp_out):
            for f in files:
                lower = f.lower()
                if lower == "vocals.wav":
                    vocals_src = os.path.join(root, f)
                elif lower in ("no_vocals.wav", "accompaniment.wav"):
                    inst_src = os.path.join(root, f)

        if vocals_src and inst_src:
            shutil.copyfile(vocals_src, os.path.join(out_dir, "vocals.wav"))
            shutil.copyfile(inst_src, os.path.join(out_dir, "instrumental.wav"))
            with open(os.path.join(out_dir, "meta.json"), "w", encoding="utf-8") as mf:
                json.dump({"engine": "demucs", "model": "htdemucs"}, mf)
            return True
        return False
    finally:
        shutil.rmtree(tmp_out, ignore_errors=True)


def ensure_pcm_wav(input_path: str, work_dir: str) -> str:
    if input_path.lower().endswith(".wav"):
        try:
            with wave.open(input_path, "rb") as wf:
                if wf.getsampwidth() == 2 and wf.getnchannels() in (1, 2):
                    return input_path
        except wave.Error:
            pass

    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise RuntimeError(
            "Input is not 16-bit PCM WAV and ffmpeg is not installed. "
            "Upload a 16-bit WAV file or install ffmpeg/demucs."
        )

    converted = os.path.join(work_dir, "converted.wav")
    cmd = [ffmpeg, "-y", "-i", input_path, "-ac", "2", "-ar", "44100", "-sample_fmt", "s16", converted]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
    if proc.returncode != 0:
        raise RuntimeError(f"ffmpeg conversion failed: {proc.stderr[-300:]}")
    return converted


def clamp16(v: float) -> int:
    iv = int(v)
    if iv > 32767:
        return 32767
    if iv < -32768:
        return -32768
    return iv


def run_mid_side_dsp(input_path: str, out_dir: str) -> None:
    """
    Bass-preserving Mid-Side vocal isolation & instrumental extraction:
      - Mid = (L + R) * 0.5   (lead vocals + kick + bass)
      - Side = (L - R) * 0.5  (stereo instruments, guitars, synths, reverb)
      - Low-pass Mid at ~180Hz to retain kick & bass in instrumental
      - High-pass Mid above ~180Hz for isolated lead vocals stem
    """
    work_dir = tempfile.mkdtemp(prefix="karaoke-dsp-")
    try:
        wav_path = ensure_pcm_wav(input_path, work_dir)
        with wave.open(wav_path, "rb") as wf:
            nchannels = wf.getnchannels()
            sampwidth = wf.getsampwidth()
            framerate = wf.getframerate()
            nframes = wf.getnframes()
            raw = wf.readframes(nframes)

        if sampwidth != 2:
            raise RuntimeError("Only 16-bit PCM WAV supported in DSP fallback.")

        samples = array.array("h")
        samples.frombytes(raw)
        if sys.byteorder == "big":
            samples.byteswap()

        # 1-pole low-pass coefficient for ~180 Hz bass crossover
        rc = 1.0 / (2.0 * math.pi * 180.0)
        dt = 1.0 / max(8000, framerate)
        alpha = dt / (rc + dt)

        vocals_out = array.array("h")
        inst_out = array.array("h")
        lp_state = 0.0

        if nchannels == 2:
            for i in range(0, len(samples) - 1, 2):
                l = samples[i]
                r = samples[i + 1]
                mid = (l + r) * 0.5
                side = (l - r) * 0.5

                lp_state += alpha * (mid - lp_state)
                vocal_band = mid - lp_state

                # Instrumental: stereo side + preserved mono bass
                inst_l = clamp16(side + lp_state)
                inst_r = clamp16(-side + lp_state)
                voc_s = clamp16(vocal_band)

                inst_out.append(inst_l)
                inst_out.append(inst_r)
                vocals_out.append(voc_s)
                vocals_out.append(voc_s)
        else:
            # Mono fallback: spectral split (high-mid vocals vs low-end instrumental)
            for s in samples:
                lp_state += alpha * (s - lp_state)
                voc_s = clamp16(s - lp_state)
                inst_s = clamp16(lp_state)
                vocals_out.append(voc_s)
                vocals_out.append(voc_s)
                inst_out.append(inst_s)
                inst_out.append(inst_s)

        if sys.byteorder == "big":
            vocals_out.byteswap()
            inst_out.byteswap()

        for fname, buf in (("vocals.wav", vocals_out), ("instrumental.wav", inst_out)):
            with wave.open(os.path.join(out_dir, fname), "wb") as out_wf:
                out_wf.setnchannels(2)
                out_wf.setsampwidth(2)
                out_wf.setframerate(framerate)
                out_wf.writeframes(buf.tobytes())

        with open(os.path.join(out_dir, "meta.json"), "w", encoding="utf-8") as mf:
            json.dump({"engine": "mid-side-dsp", "sampleRate": framerate, "frames": nframes}, mf)
    finally:
        shutil.rmtree(work_dir, ignore_errors=True)


def main() -> int:
    if len(sys.argv) < 3:
        print("Usage: separate.py <input_audio> <output_dir>", file=sys.stderr)
        return 2

    input_path = os.path.abspath(sys.argv[1])
    out_dir = os.path.abspath(sys.argv[2])
    os.makedirs(out_dir, exist_ok=True)

    if not os.path.isfile(input_path):
        print(f"Input file not found: {input_path}", file=sys.stderr)
        return 1

    try:
        if run_demucs(input_path, out_dir):
            print(json.dumps({"status": "ready", "engine": "demucs"}))
            return 0
        run_mid_side_dsp(input_path, out_dir)
        print(json.dumps({"status": "ready", "engine": "mid-side-dsp"}))
        return 0
    except Exception as exc:
        print(f"Stem separation failed: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
