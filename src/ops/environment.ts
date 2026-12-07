// Time of day and weather: plain map fields (ambientColor, weather, ambience), no triggers, so
// they're safe in every game mode. Values are the ones the stock ops use (scan-game --fields).

import type { DscMap } from "../core/types";
import type { Rng } from "../core/rng";

/** Lighting presets from the stock ops' ambientColor values. "day" leaves the map's own light. */
export const TIMES = {
  day: undefined,
  /** Warm, low sun (op_infestor_training). */
  dusk: 0xe6b26e,
  /**
   * Near pitch black: night vision and the map's lamps matter (op_power_outage). Verified dark
   * in game (Test E). There is no "night": a dim ambientColor, the stock night sky + moon in
   * layers, and settings.filterType "night" all left a daytime map looking like day.
   */
  blackout: 0x141414,
} as const;
export type TimeOfDay = keyof typeof TIMES;
export const TIME_CHOICES = [...(Object.keys(TIMES) as TimeOfDay[]), "random"] as const;

/** Weather values the stock maps use, with the ambience sound that goes with each. */
export const WEATHERS = {
  clear: { weather: "", ambience: undefined },
  rain: { weather: "rain", ambience: "amb_rain" },
  snow: { weather: "snow", ambience: "amb_wind" },
  desert: { weather: "desert", ambience: "amb_wind" },
  forest: { weather: "forest", ambience: "amb_forest" },
} as const;
export type Weather = keyof typeof WEATHERS;
export const WEATHER_CHOICES = ["map", ...(Object.keys(WEATHERS) as Weather[]), "random"] as const;

export const KNOWN_WEATHER_VALUES: readonly string[] = Object.values(WEATHERS).map((w) => w.weather);

export interface EnvironmentSummary {
  time: TimeOfDay;
  /** The map's weather value after the modifier ("" = clear). */
  weather: string;
}

export function applyEnvironment(
  map: DscMap,
  rng: Rng,
  time: TimeOfDay | "random" = "day",
  weather: Weather | "map" | "random" = "map",
): EnvironmentSummary {
  // Random blackout is rarer: it's hard going even with night vision.
  const t: TimeOfDay = time === "random" ? rng.weighted([["day", 5], ["dusk", 3], ["blackout", 2]]) : time;
  const color = TIMES[t];
  if (color !== undefined) map.ambientColor = color;

  const w: Weather | "map" = weather === "random" ? rng.pick(Object.keys(WEATHERS) as Weather[]) : weather;
  if (w !== "map") {
    const preset = WEATHERS[w];
    map.weather = preset.weather;
    if (preset.ambience) map.ambience = preset.ambience;
    // No rain sound under a clear sky.
    else if (map.ambience === "amb_rain") map.ambience = "amb_wind";
  }
  return { time: t, weather: String(map.weather ?? "") };
}

