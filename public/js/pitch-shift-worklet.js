'use strict';

class SundayRoomPitchShiftProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      {
        name: 'pitchRatio',
        defaultValue: 1.0,
        minValue: 0.5,
        maxValue: 2.0,
        automationRate: 'k-rate'
      }
    ];
  }

  constructor(options) {
    super();
    const grainSize = Math.max(256, Math.min(4096, Number(options?.processorOptions?.grainSize) || 1024));
    this.grainSize = grainSize;
    this.hopSize = Math.floor(grainSize / 2);
    this.ringSize = grainSize * 4;
    this.channelStates = [];
  }

  _ensureChannelState(channel) {
    while (this.channelStates.length <= channel) {
      this.channelStates.push({
        buffer: new Float32Array(this.ringSize),
        writeIndex: 0,
        framesSinceGrain: 0,
        nextGrain: 0,
        grains: [
          { active: false, age: 0, readPos: 0 },
          { active: false, age: 0, readPos: 0 }
        ]
      });
    }
    return this.channelStates[channel];
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!output || output.length === 0) return true;

    const ratioParam = parameters.pitchRatio;
    const ratio = ratioParam && ratioParam.length ? ratioParam[0] : 1.0;
    const grainSize = this.grainSize;
    const hopSize = this.hopSize;
    const ringSize = this.ringSize;

    for (let channel = 0; channel < output.length; channel++) {
      const outputData = output[channel];
      const inputData = input && input.length
        ? input[Math.min(channel, input.length - 1)]
        : null;
      const state = this._ensureChannelState(channel);

      for (let index = 0; index < outputData.length; index++) {
        const sample = inputData ? (inputData[index] || 0) : 0;
        state.buffer[state.writeIndex] = sample;

        if (state.framesSinceGrain === 0) {
          const grain = state.grains[state.nextGrain];
          grain.active = true;
          grain.age = 0;
          grain.readPos = (state.writeIndex - grainSize * 2 + ringSize) % ringSize;
          state.nextGrain = (state.nextGrain + 1) % state.grains.length;
        }

        let mixed = 0;
        for (let g = 0; g < state.grains.length; g++) {
          const grain = state.grains[g];
          if (!grain.active) continue;
          const base = Math.floor(grain.readPos) % ringSize;
          const next = (base + 1) % ringSize;
          const fraction = grain.readPos - Math.floor(grain.readPos);
          const sourceSample = state.buffer[base] * (1 - fraction) + state.buffer[next] * fraction;
          const phase = grain.age / Math.max(1, grainSize - 1);
          const hann = 0.5 - 0.5 * Math.cos(2 * Math.PI * phase);
          mixed += sourceSample * hann;
          grain.age += 1;
          grain.readPos = (grain.readPos + ratio) % ringSize;
          if (grain.age >= grainSize) grain.active = false;
        }

        outputData[index] = Math.max(-1, Math.min(1, mixed));
        state.writeIndex = (state.writeIndex + 1) % ringSize;
        state.framesSinceGrain = (state.framesSinceGrain + 1) % hopSize;
      }
    }

    return true;
  }
}

registerProcessor('sundayroom-pitch-shifter', SundayRoomPitchShiftProcessor);
