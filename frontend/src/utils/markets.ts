import type { Cinema } from "@/types/api";

// The two markets in the dataset. Market is the cinema's own country field, not a union declared
// here, so they cannot drift: a third market is an API contract change this follows
// automatically.
export type Market = Cinema["country"];

export const MARKETS: { id: Market; label: string; inSentence: string }[] = [
  { id: "IN", label: "India", inSentence: "India" },
  { id: "GB", label: "United Kingdom", inSentence: "the UK" },
];

// The opening shot and the only fixed camera left; everything else fits the thing being talked
// about. bearing tilts the planet's axis so it reads as an object. pitch stays zero this far out,
// since an oblique sphere looks like a rendering mistake.
export const PLANET = {
  center: [34, 34] as [number, number],
  zoom: 1.6,
  bearing: -22,
  pitch: 0,
};

// Applied the moment the camera is framing something real.
export const GROUND_BEARING = -22;
// Pitch is for arrival and it ramps. A planet and a country are read, not looked into, so
// perspective does not help; a city is where the tilt starts. fitBounds under pitch fits a
// trapezoid, which pushes India into the corner. A radius is zero because at 42 degrees a 5km
// circle draws half again as wide as tall.
export const COUNTRY_PITCH = 0;
export const RADIUS_PITCH = 0;
export const CITY_PITCH = 35;
export const GROUND_PITCH = 50;

// The map container is wider and taller than what you can see: its left is behind the panel and
// the hero clips 90px at the top and bottom. Padding allows for that so framed things stay in view.
export const FRAME_PADDING = { left: 380, right: 160, top: 200, bottom: 220 };

// Under the breakpoint the map has a block of its own and nothing covers it. Desktop padding is
// wider than a phone canvas, and fitBounds drops the move when padding leaves no room.
const NARROW_MAX = 860;
const FRAME_PADDING_NARROW = { left: 32, right: 32, top: 32, bottom: 32 };

export function framePadding(containerWidth: number) {
  return containerWidth <= NARROW_MAX ? FRAME_PADDING_NARROW : FRAME_PADDING;
}