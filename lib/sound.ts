"use client";

import { create } from "zustand";

type Sound = "place" | "connect" | "undo" | "complete" | "water" | "pebble";
type Preferences = { muted: boolean; ambient: boolean; light: boolean };
export const usePreferences = create<Preferences>(() => ({ muted: false, ambient: true, light: false }));

let context: AudioContext | undefined;
let output: GainNode | undefined;
let bed: GainNode | undefined;
let noise: AudioBuffer | undefined;

function makeNoise(audio: AudioContext) {
  const buffer = audio.createBuffer(1, audio.sampleRate * 3, audio.sampleRate);
  const data = buffer.getChannelData(0);
  let smooth = 0;
  for (let index = 0; index < data.length; index++) {
    smooth = (smooth + .024 * (Math.random() * 2 - 1)) / 1.024;
    data[index] = smooth * 5;
  }
  return buffer;
}

export function refreshAudio(foreground = !document.hidden) {
  if (!context || !output || !bed) return;
  const prefs = usePreferences.getState();
  const time = context.currentTime;
  output.gain.setTargetAtTime(prefs.muted || !foreground ? 0 : .64, time, .075);
  bed.gain.setTargetAtTime(prefs.ambient ? .045 : 0, time, .28);
}

export function unlockAudio() {
  if (!context) {
    const Audio = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Audio) return;
    context = new Audio();
    output = context.createGain();
    output.gain.value = 0;
    output.connect(context.destination);
    bed = context.createGain();
    bed.gain.value = 0;
    bed.connect(output);
    noise = makeNoise(context);

    const air = context.createBufferSource();
    air.buffer = noise;
    air.loop = true;
    const low = context.createBiquadFilter();
    low.type = "lowpass";
    low.frequency.value = 420;
    air.connect(low).connect(bed);
    air.start();

    const hum = context.createOscillator();
    hum.frequency.value = 65.41;
    const humGain = context.createGain();
    humGain.gain.value = .13;
    hum.connect(humGain).connect(bed);
    hum.start();
    const breath = context.createOscillator();
    breath.frequency.value = .12;
    const breathDepth = context.createGain();
    breathDepth.gain.value = .04;
    breath.connect(breathDepth).connect(humGain.gain);
    breath.start();
  }
  if (context.state !== "running") void context.resume().catch(() => {});
  refreshAudio();
}

function tone(frequency: number, delay: number, length: number, volume: number, slide = 1) {
  if (!context || !output) return;
  const start = context.currentTime + delay;
  const wave = context.createOscillator();
  const envelope = context.createGain();
  wave.type = "sine";
  wave.frequency.setValueAtTime(frequency, start);
  wave.frequency.exponentialRampToValueAtTime(frequency * slide, start + length);
  envelope.gain.setValueAtTime(.0001, start);
  envelope.gain.exponentialRampToValueAtTime(volume, start + .024);
  envelope.gain.exponentialRampToValueAtTime(.0001, start + length);
  wave.connect(envelope).connect(output);
  wave.start(start);
  wave.stop(start + length + .02);
}

function wash(length: number, high: number, low: number, volume: number) {
  if (!context || !output || !noise) return;
  const time = context.currentTime;
  const source = context.createBufferSource();
  source.buffer = noise;
  const filter = context.createBiquadFilter();
  filter.type = "bandpass";
  filter.Q.value = .65;
  filter.frequency.setValueAtTime(high, time);
  filter.frequency.exponentialRampToValueAtTime(low, time + length);
  const envelope = context.createGain();
  envelope.gain.setValueAtTime(.0001, time);
  envelope.gain.exponentialRampToValueAtTime(volume, time + .065);
  envelope.gain.exponentialRampToValueAtTime(.0001, time + length);
  source.connect(filter).connect(envelope).connect(output);
  source.start(time, Math.random());
  source.stop(time + length + .03);
}

export function play(sound: Sound, intensity = 1) {
  if (!context || document.hidden || usePreferences.getState().muted) return;
  switch (sound) {
    case "place": tone(349, 0, .29, .09, .84); wash(.18, 860, 470, .08); break;
    case "connect": tone(392, 0, .35, .075); tone(523.25, .07, .43, .064); break;
    case "undo": tone(320, 0, .27, .065, .73); break;
    case "complete": tone(440, 0, .52, .077); tone(554.37, .10, .55, .060); tone(659.25, .21, .67, .051); break;
    case "pebble": tone(230 + intensity * 170, 0, .22, .047 * intensity, .82); wash(.14, 600, 350, .055 * intensity); break;
    case "water":
      wash(.96, 2400, 740, .25);
      for (let index = 0; index < 9; index++) tone(570 + Math.random() * 610, index * .082, .13, .029, 1.22);
      break;
  }
}
