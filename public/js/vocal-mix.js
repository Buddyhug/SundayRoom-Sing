'use strict';

(function (global) {
  // The original element remains the clock for video, lyrics, CD+G and seeking.
  // Never route microphones or master output through the vocal adjustment.
  class StageVocalMix {
    constructor(media, context, destination = context.destination) {
      this.media = media;
      this.ctx = context;
      this.destination = destination;
      this.original = context.createGain();
      this.original.connect(destination);
      this.adjustment = context.createGain();
      this.adjustment.gain.value = 0;

      // Downmix to (L + R) / 2. A first-order high-pass keeps bass in
      // the backing mix. Adding (level - 1) * center preserves stereo sides.
      const pole = Math.exp(-2 * Math.PI * 160 / context.sampleRate);
      const scale = (1 + pole) / 2;
      const center = context.createIIRFilter([scale, -scale], [1, -pole]);
      center.channelCountMode = 'explicit';
      center.channelCount = 1;
      center.connect(this.adjustment).connect(this.original);
      this.source = context.createMediaElementSource(media);
      this.source.connect(this.original);
      this.source.connect(center);
      this.level = 1;
      this.events = new AbortController();
      const options = { signal: this.events.signal };
      for (const event of ['pause', 'waiting', 'seeking', 'ended', 'error']) {
        media.addEventListener(event, () => this.pauseStems(), options);
      }
      for (const event of ['playing', 'seeked', 'ratechange', 'timeupdate']) {
        media.addEventListener(event, () => this.syncStems(), options);
      }
    }

    setLevel(percent) {
      this.level = Math.max(0, Math.min(150, percent)) / 100;
      this.adjustment.gain.setTargetAtTime(this.level - 1, this.ctx.currentTime, 0.02);
      this.stems?.vocals.gain.setTargetAtTime(this.level, this.ctx.currentTime, 0.02);
    }

    async separate(libraryId, token, onChange) {
      const headers = { 'X-SundayRoom-Session': token, 'Content-Type': 'application/json' };
      const job = { headers };
      this.job = job;
      this.error = '';
      onChange();
      try {
        const start = await fetch('/api/stems/separate', {
          method: 'POST', headers, body: JSON.stringify({ libraryId })
        });
        if (!start.ok) throw new Error();
        const { jobId } = await start.json();
        job.url = '/api/stems/' + encodeURIComponent(jobId);
        if (this.job !== job) return this.cancelJob(job);
        for (let attempt = 0; attempt < 720; attempt++) {
          await new Promise((resolve) => setTimeout(resolve, 1000));
          if (this.job !== job) return;
          const result = await fetch(job.url, { headers, cache: 'no-store' });
          if (!result.ok) throw new Error();
          const data = await result.json();
          if (this.job !== job) return;
          if (data.status === 'processing') continue;
          if (data.status !== 'ready' || !data.instrumentalUrl || !data.vocalsUrl) throw new Error();
          this.useStems(data, () => {
            this.error = 'Could not play the stems. Using the original track.';
            onChange();
          });
          this.job = null;
          onChange();
          return;
        }
        throw new Error();
      } catch {
        if (this.job !== job) return;
        this.cancelJob();
        this.clearStems();
        this.error = 'Separation failed. Check the local stem worker and try again.';
        onChange();
      }
    }

    cancelJob(job = this.job) {
      if (job?.url) fetch(job.url, { method: 'DELETE', headers: job.headers }).catch(() => {});
      if (this.job === job) this.job = null;
    }

    useStems(job, onError) {
      this.clearStems();
      const output = this.ctx.createGain();
      output.gain.value = 0;
      output.connect(this.destination);
      const vocals = this.ctx.createGain();
      vocals.gain.value = this.level;
      vocals.connect(output);
      const players = [new Audio(job.instrumentalUrl), new Audio(job.vocalsUrl)];
      const stems = { players, vocals, output, starting: false, engine: job.engine };
      this.stems = stems;
      stems.fail = () => {
        if (this.stems !== stems) return;
        this.clearStems();
        onError();
      };
      players.forEach((player, i) => {
        player.onerror = stems.fail;
        this.ctx.createMediaElementSource(player).connect(i ? vocals : output);
      });
      this.syncStems();
    }

    pauseStems() {
      if (!this.stems) return;
      for (const player of this.stems.players) player.pause();
      this.stems.output.gain.value = 0;
    }

    async syncStems() {
      const { media, stems } = this;
      if (!stems || media.paused || media.seeking || media.readyState < 3 || stems.starting) return;
      for (const player of stems.players) {
        if (player.playbackRate !== media.playbackRate) player.playbackRate = media.playbackRate;
        if (Math.abs(player.currentTime - media.currentTime) > 0.06) player.currentTime = media.currentTime;
      }
      if (stems.players.every((player) => !player.paused)) return;
      stems.starting = true;
      try {
        await Promise.all(stems.players.map((player) => player.play()));
        if (this.stems !== stems || media.paused || media.seeking || stems.players.some((p) => p.paused)) return;
        this.original.gain.value = 0;
        stems.output.gain.value = 1;
      } catch (error) {
        if (error.name !== 'AbortError') stems.fail();
      } finally {
        stems.starting = false;
      }
    }

    clearStems() {
      if (!this.stems) return;
      this.pauseStems();
      this.original.gain.value = 1;
      for (const player of this.stems.players) {
        player.onerror = null;
        player.removeAttribute('src');
        player.load();
      }
      this.stems.output.disconnect();
      this.stems = null;
    }

    dispose() {
      this.cancelJob();
      this.events.abort();
      this.clearStems();
      this.source.disconnect();
      this.original.disconnect();
    }
  }

  global.StageVocalMix = StageVocalMix;
})(typeof window !== 'undefined' ? window : globalThis);
