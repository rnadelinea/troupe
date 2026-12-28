import type { ReactNode } from "react";
import { useWeatherShown } from "@/lib/use-weather";
import type { DayWeather, Sky, StopWeather } from "@/lib/weather";

const Cloud = ({ up = 0 }: { up?: number }) => (
  <g className="soft" transform={up ? `translate(0 ${-up})` : undefined}>
    <circle cx="6.9" cy="14" r="4.3" />
    <circle cx="12" cy="10.4" r="5.7" />
    <circle cx="17.3" cy="13.8" r="4.5" />
    <path d="M6.9 12h10.4v6.3H6.9z" />
  </g>
);
const RAYS = [[21.4, 12], [18.65, 18.65], [12, 21.4], [5.35, 18.65], [2.6, 12], [5.35, 5.35], [12, 2.6], [18.65, 5.35]];

/** Two shades of the accent, with one part that barely moves */
const ART: Record<Sky, { name: string; art: ReactNode }> = {
  sun: { name: "Sunny", art: <>
    <circle cx="12" cy="12" r="5.2" />
    <g className="soft sky-glow">{RAYS.map(([x, y]) => <circle key={`${x} ${y}`} cx={x} cy={y} r="1.15" />)}</g>
  </> },
  moon: { name: "Clear", art: <>
    <path d="M19.2 14.9A8 8 0 1 1 9.6 4.6a6.5 6.5 0 0 0 9.6 10.3z" />
    <g className="soft sky-glow"><circle cx="16.4" cy="5.2" r="1.15" /><circle cx="20.2" cy="9" r="1.15" /></g>
  </> },
  cloud: { name: "Cloudy", art: <g className="sky-float"><Cloud /></g> },
  fog: { name: "Fog", art: <>
    <Cloud up={4.5} />
    <path className="sky-slip" d="M7.3 16.3h5.9a1.3 1.3 0 0 1 0 2.6H6a1.3 1.3 0 0 1 0-2.6zM10.5 20.2H18a1.3 1.3 0 0 1 0 2.6h-7.5a1.3 1.3 0 0 1 0-2.6z" />
  </> },
  rain: { name: "Rain", art: <>
    <Cloud up={4} />
    <path className="sky-fall" d="M8.7 17c1.2 1.6 1.7 2.3 1.7 3.1a1.7 1.7 0 0 1-3.4 0c0-.8.5-1.5 1.7-3.1zM15.3 17c1.2 1.6 1.7 2.3 1.7 3.1a1.7 1.7 0 0 1-3.4 0c0-.8.5-1.5 1.7-3.1z" />
  </> },
  snow: { name: "Snow", art: <>
    <Cloud up={4} />
    <g className="sky-fall sky-slow"><circle cx="7.5" cy="18.2" r="1.5" /><circle cx="12.2" cy="20.8" r="1.5" /><circle cx="16.9" cy="18.2" r="1.5" /></g>
  </> },
};

const SkyIcon = ({ sky }: { sky: Sky }) => (
  <svg className="sky" viewBox="0 0 24 24" aria-hidden="true">{ART[sky].art}</svg>
);

/** Beside a stop: the weather while you're there */
export function StopSky({ weather }: { weather: StopWeather }) {
  return (
    <span className="stop-weather" role="img" aria-label={`${ART[weather.sky].name}, ${weather.temp}°C`}>
      <SkyIcon sky={weather.sky} />
      <span>{weather.temp}°</span>
    </span>
  );
}

/** Beside a day's name: the weather it's remembered by, with its high and low. The words are under the name */
export function DaySky({ weather }: { weather: DayWeather }) {
  return (
    <span className="day-weather" role="img" aria-label={`High ${weather.high}°C, low ${weather.low}°C`}>
      <SkyIcon sky={weather.sky} />
      <span><b>{weather.high}°</b> {weather.low}°</span>
    </span>
  );
}

/** Its license asks for this wherever the forecast is shown */
export const WeatherCredit = () => useWeatherShown() && (
  <p className="weather-credit">
    Weather by <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>
  </p>
);
