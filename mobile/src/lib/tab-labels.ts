// Bottom tab label sizing (pure, unit-tested). Owner screenshot on a
// 360dp Redmi showed "Messag..." truncated: the default label container
// ellipsized at large system font scales. Labels now render full-width
// centred, capped font scaling, and shrink-to-fit as a last resort, so
// Messages / Bookings / Dashboard always show in full at 360-390dp.
export const TAB_LABEL_MAX_FONT_MULTIPLIER = 1.25;
export const TAB_LABEL_MIN_FONT_SCALE = 0.8;

/** Uniform label size for the bar width; never below a readable 10.5. */
export function tabLabelFontSize(windowWidth: number): number {
  return windowWidth >= 390 ? 11 : 10.5;
}

/**
 * Rough rendered width of a bold label. Plus Jakarta Sans Bold averages
 * about 0.58em per glyph for these labels; used only to prove the
 * longest labels fit one tab item at the capped font multiplier.
 */
export function estimatedTabLabelWidth(label: string, windowWidth: number): number {
  return label.length * 0.58 * tabLabelFontSize(windowWidth) * TAB_LABEL_MAX_FONT_MULTIPLIER;
}
