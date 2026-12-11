"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

export type PinStyle = "teardrop" | "square";
export type HudStyle = "sage" | "ocean" | "berry";

type UIState = {
  selectedPinId: string | null;
  mapTheme: "system" | "light" | "dark";
  pinStyle: PinStyle;
  hudStyle: HudStyle;
  autoplay: boolean;
  volume: number;
  muted: boolean;
  showPublicPins: boolean;
  setSelectedPinId: (id: string | null) => void;
  setMapTheme: (theme: "system" | "light" | "dark") => void;
  setPinStyle: (style: PinStyle) => void;
  setHudStyle: (style: HudStyle) => void;
  setAutoplay: (value: boolean) => void;
  setVolume: (value: number) => void;
  setMuted: (value: boolean) => void;
  setShowPublicPins: (value: boolean) => void;
};

export const useUIStore = create<UIState>()(
  persist(
    (set) => ({
      selectedPinId: null,
      mapTheme: "system",
      pinStyle: "teardrop",
      hudStyle: "sage",
      // A memory's first song fades in when it opens; people can turn this off in Settings.
      autoplay: true,
      volume: 0.7,
      muted: false,
      // Opt-in: strangers' public memories stay off the map until the person asks for them.
      showPublicPins: false,
      setSelectedPinId: (selectedPinId) => set({ selectedPinId }),
      setMapTheme: (mapTheme) => set({ mapTheme }),
      setPinStyle: (pinStyle) => set({ pinStyle }),
      setHudStyle: (hudStyle) => set({ hudStyle }),
      setAutoplay: (autoplay) => set({ autoplay }),
      setVolume: (volume) => set({ volume }),
      setMuted: (muted) => set({ muted }),
      setShowPublicPins: (showPublicPins) => set({ showPublicPins })
    }),
    {
      name: "map-of-memories-player",
      storage: createJSONStorage(() => localStorage),
      // v1 made public pins opt-in (saved v0 values were the old "on" default) and briefly turned autoplay off.
      // v2 restores autoplay as the default for anyone v1 turned it off for.
      version: 2,
      migrate: (persisted, version) => {
        const state = (persisted ?? {}) as Partial<UIState>;
        if (version < 1) return { ...state, showPublicPins: false };
        if (version < 2) return { ...state, autoplay: true };
        return state;
      },
      partialize: ({ autoplay, volume, muted, mapTheme, pinStyle, hudStyle, showPublicPins }) => ({
        autoplay, volume, muted, mapTheme, pinStyle, hudStyle, showPublicPins
      })
    }
  )
);
