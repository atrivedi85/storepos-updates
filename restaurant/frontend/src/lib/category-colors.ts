export interface CategoryColorClasses {
  bg: string;
  text: string;
  border: string;
  activeBg: string;
  activeText: string;
  /** Solid colour for the edge of a text tile and the dot on a category button. */
  stripe: string;
}

const CATEGORY_COLORS: Record<string, CategoryColorClasses> = {
  red: {
    bg: 'bg-red-50 dark:bg-red-950/40',
    text: 'text-red-700 dark:text-red-300',
    border: 'border-red-200 dark:border-red-800/40',
    activeBg: 'bg-red-700',
    activeText: 'text-white',
    stripe: 'bg-red-500',
  },
  orange: {
    bg: 'bg-orange-50 dark:bg-orange-950/40',
    text: 'text-orange-700 dark:text-orange-300',
    border: 'border-orange-200 dark:border-orange-800/40',
    activeBg: 'bg-orange-700',
    activeText: 'text-white',
    stripe: 'bg-orange-500',
  },
  amber: {
    bg: 'bg-amber-50 dark:bg-amber-950/40',
    text: 'text-amber-700 dark:text-amber-300',
    border: 'border-amber-200 dark:border-amber-800/40',
    activeBg: 'bg-amber-700',
    activeText: 'text-white',
    stripe: 'bg-amber-500',
  },
  yellow: {
    bg: 'bg-yellow-50 dark:bg-yellow-950/40',
    text: 'text-yellow-700 dark:text-yellow-300',
    border: 'border-yellow-200 dark:border-yellow-800/40',
    activeBg: 'bg-yellow-700',
    activeText: 'text-white',
    stripe: 'bg-yellow-500',
  },
  lime: {
    bg: 'bg-lime-50 dark:bg-lime-950/40',
    text: 'text-lime-700 dark:text-lime-300',
    border: 'border-lime-200 dark:border-lime-800/40',
    activeBg: 'bg-lime-700',
    activeText: 'text-white',
    stripe: 'bg-lime-500',
  },
  green: {
    bg: 'bg-green-50 dark:bg-green-950/40',
    text: 'text-green-700 dark:text-green-300',
    border: 'border-green-200 dark:border-green-800/40',
    activeBg: 'bg-green-700',
    activeText: 'text-white',
    stripe: 'bg-green-500',
  },
  emerald: {
    bg: 'bg-emerald-50 dark:bg-emerald-950/40',
    text: 'text-emerald-700 dark:text-emerald-300',
    border: 'border-emerald-200 dark:border-emerald-800/40',
    activeBg: 'bg-emerald-700',
    activeText: 'text-white',
    stripe: 'bg-emerald-500',
  },
  teal: {
    bg: 'bg-teal-50 dark:bg-teal-950/40',
    text: 'text-teal-700 dark:text-teal-300',
    border: 'border-teal-200 dark:border-teal-800/40',
    activeBg: 'bg-teal-700',
    activeText: 'text-white',
    stripe: 'bg-teal-500',
  },
  cyan: {
    bg: 'bg-cyan-50 dark:bg-cyan-950/40',
    text: 'text-cyan-700 dark:text-cyan-300',
    border: 'border-cyan-200 dark:border-cyan-800/40',
    activeBg: 'bg-cyan-700',
    activeText: 'text-white',
    stripe: 'bg-cyan-500',
  },
  sky: {
    bg: 'bg-sky-50 dark:bg-sky-950/40',
    text: 'text-sky-700 dark:text-sky-300',
    border: 'border-sky-200 dark:border-sky-800/40',
    activeBg: 'bg-sky-700',
    activeText: 'text-white',
    stripe: 'bg-sky-500',
  },
  blue: {
    bg: 'bg-blue-50 dark:bg-blue-950/40',
    text: 'text-blue-700 dark:text-blue-300',
    border: 'border-blue-200 dark:border-blue-800/40',
    activeBg: 'bg-blue-700',
    activeText: 'text-white',
    stripe: 'bg-blue-500',
  },
  indigo: {
    bg: 'bg-indigo-50 dark:bg-indigo-950/40',
    text: 'text-indigo-700 dark:text-indigo-300',
    border: 'border-indigo-200 dark:border-indigo-800/40',
    activeBg: 'bg-indigo-700',
    activeText: 'text-white',
    stripe: 'bg-indigo-500',
  },
  violet: {
    bg: 'bg-violet-50 dark:bg-violet-950/40',
    text: 'text-violet-700 dark:text-violet-300',
    border: 'border-violet-200 dark:border-violet-800/40',
    activeBg: 'bg-violet-700',
    activeText: 'text-white',
    stripe: 'bg-violet-500',
  },
  purple: {
    bg: 'bg-purple-50 dark:bg-purple-950/40',
    text: 'text-purple-700 dark:text-purple-300',
    border: 'border-purple-200 dark:border-purple-800/40',
    activeBg: 'bg-purple-700',
    activeText: 'text-white',
    stripe: 'bg-purple-500',
  },
  fuchsia: {
    bg: 'bg-fuchsia-50 dark:bg-fuchsia-950/40',
    text: 'text-fuchsia-700 dark:text-fuchsia-300',
    border: 'border-fuchsia-200 dark:border-fuchsia-800/40',
    activeBg: 'bg-fuchsia-700',
    activeText: 'text-white',
    stripe: 'bg-fuchsia-500',
  },
  pink: {
    bg: 'bg-pink-50 dark:bg-pink-950/40',
    text: 'text-pink-700 dark:text-pink-300',
    border: 'border-pink-200 dark:border-pink-800/40',
    activeBg: 'bg-pink-700',
    activeText: 'text-white',
    stripe: 'bg-pink-500',
  },
  rose: {
    bg: 'bg-rose-50 dark:bg-rose-950/40',
    text: 'text-rose-700 dark:text-rose-300',
    border: 'border-rose-200 dark:border-rose-800/40',
    activeBg: 'bg-rose-700',
    activeText: 'text-white',
    stripe: 'bg-rose-500',
  },
};

/** Handed out in menu order to categories the owner has not given a colour. */
const AUTO_STRIPES = [
  'bg-sky-500',
  'bg-amber-500',
  'bg-emerald-500',
  'bg-rose-500',
  'bg-violet-500',
  'bg-lime-500',
  'bg-orange-500',
  'bg-teal-500',
];

export function getCategoryColorClasses(
  color: string | null | undefined,
): CategoryColorClasses | null {
  if (!color) return null;
  return CATEGORY_COLORS[color.toLowerCase()] || null;
}

/** The category's own colour, or a steady automatic one from its place in the menu. */
export function categoryStripe(color: string | null | undefined, menuIndex: number): string {
  return (
    getCategoryColorClasses(color)?.stripe ??
    AUTO_STRIPES[Math.max(0, menuIndex) % AUTO_STRIPES.length]
  );
}
