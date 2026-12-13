"use client";

import { useEffect } from "react";
import { Moon, Sun, Volume2, VolumeX } from "lucide-react";
import { refreshAudio, unlockAudio, usePreferences } from "@/lib/sound";

const key = "spatialmind.preferences.v1";

export function PreferenceManager() {
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? "{}");
      const { light, muted, ambient } = saved ?? {};
      usePreferences.setState({
        light: light === true, muted: muted === true, ambient: ambient !== false,
      });
    } catch {}
    document.documentElement.dataset.theme = usePreferences.getState().light ? "light" : "dark";
    const unsubscribe = usePreferences.subscribe((state) => {
      document.documentElement.dataset.theme = state.light ? "light" : "dark";
      try { localStorage.setItem(key, JSON.stringify(state)); } catch {}
      refreshAudio();
    });
    const visibility = () => refreshAudio();
    document.addEventListener("pointerdown", unlockAudio, { capture: true, once: true });
    document.addEventListener("keydown", unlockAudio, { capture: true, once: true });
    document.addEventListener("visibilitychange", visibility);
    return () => {
      unsubscribe();
      document.removeEventListener("pointerdown", unlockAudio, true);
      document.removeEventListener("keydown", unlockAudio, true);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);
  return null;
}

export function PreferenceButtons() {
  const light = usePreferences((state) => state.light);
  const muted = usePreferences((state) => state.muted);
  return <>
    <button type="button" className="icon-button" aria-label={light ? "Switch to dark mode" : "Switch to light mode"}
      title={light ? "Use dark mode" : "Use light mode"} onClick={() => usePreferences.setState({ light: !light })}>
      {light ? <Moon size={17} /> : <Sun size={17} />}
    </button>
    <button type="button" className="icon-button" aria-label={muted ? "Unmute sound" : "Mute sound"}
      title={muted ? "Unmute sound" : "Mute sound"} onClick={() => usePreferences.setState({ muted: !muted })}>
      {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
    </button>
  </>;
}
