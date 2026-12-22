/** Restaurant Desk ships dark-only. Set NEXT_PUBLIC_THEME_CHOICE=1 for both the build and this
 * run to exercise the light/system engine that is kept behind that switch. */
export const THEME_CHOICE = process.env.NEXT_PUBLIC_THEME_CHOICE === '1';
