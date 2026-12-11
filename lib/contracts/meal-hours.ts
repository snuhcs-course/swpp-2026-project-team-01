// The part of the day a meeting's purpose names (group-chat-scheduling design
// 21): a purpose that names one meal or a drink keeps the options in its hours,
// and the room page opens its grid there (design 26). Browser-safe.
const MEALS: readonly { readonly words: RegExp; readonly start: string; readonly end: string; readonly label: string }[] = [
  { end: "11:00", label: "아침", start: "08:00", words: /아침|조식|breakfast/iu },
  { end: "15:00", label: "브런치", start: "10:00", words: /브런치|brunch/iu },
  { end: "14:00", label: "점심", start: "11:00", words: /점심|중식|런치|lunch/iu },
  { end: "22:00", label: "저녁", start: "17:00", words: /저녁|석식|디너|dinner|회식|술|맥주|한잔|저녁식사/iu },
];

export function mealHours(purpose: string | null | undefined) {
  if (!purpose) return null;
  const meal = MEALS.filter((entry) => entry.words.test(purpose));
  // Two meals named ("점심이나 저녁") say nothing about the hour.
  return meal.length === 1 ? { end: meal[0]!.end, label: meal[0]!.label, start: meal[0]!.start } : null;
}
