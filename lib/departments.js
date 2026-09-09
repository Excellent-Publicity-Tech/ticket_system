/**
 * Single source of truth for department options.
 *
 * These values are what get written to `User.department`, so this list is
 * the whole vocabulary — the pickers, the roster filter and the labels all
 * read from here.
 */

export const DEPARTMENTS = [
    { value: 'team', label: 'Team' },
    { value: 'sales', label: 'Sales Team' },
    { value: 'operations', label: 'Operations Team' },
    { value: 'accounts', label: 'Accounts Team' },
    { value: 'it', label: 'IT Team' },
    { value: 'developers', label: 'Developer Team' },
    { value: 'marketing', label: 'Marketing Team' },
    { value: 'design', label: 'Designer Team' },
    { value: 'hr', label: 'HR' },
    { value: 'internal', label: 'Internal Team' },
];

export const DEPARTMENT_VALUES = DEPARTMENTS.map((d) => d.value);

export const DEPARTMENT_LABELS = Object.fromEntries(
    DEPARTMENTS.map((d) => [d.value, d.label]),
);

/**
 * Values retired from the list above, mapped to their replacement. Kept so
 * old rows (and any CSV still using the old wording) resolve to a current
 * department instead of showing a dead label.
 */
export const LEGACY_DEPARTMENT_ALIASES = {
    Team: 'team',
    coders: 'developers',
    developer: 'developers',
    management: 'internal',
    support: 'team',
    finance: 'accounts',
    legal: 'internal',
    other: 'team',
    engineering: 'developers',
};

/** Resolve any stored value — current, legacy or free text — to a slug. */
export function normalizeDepartment(value) {
    if (!value) return null;
    const raw = String(value).trim();
    if (!raw) return null;
    if (DEPARTMENT_LABELS[raw]) return raw;
    if (LEGACY_DEPARTMENT_ALIASES[raw]) return LEGACY_DEPARTMENT_ALIASES[raw];

    const lower = raw.toLowerCase();
    if (DEPARTMENT_LABELS[lower]) return lower;

    const alias = Object.keys(LEGACY_DEPARTMENT_ALIASES).find((k) => k.toLowerCase() === lower);
    if (alias) return LEGACY_DEPARTMENT_ALIASES[alias];

    // Match on the label itself, e.g. a CSV column containing "Sales Team".
    const byLabel = DEPARTMENTS.find((d) => d.label.toLowerCase() === lower);
    return byLabel ? byLabel.value : null;
}

/**
 * Label for a stored department value. Unrecognised free text (e.g. from a
 * CSV import) is shown as-is rather than blanking the cell.
 */
export function getDepartmentLabel(value) {
    if (!value) return '';
    const slug = normalizeDepartment(value);
    return slug ? DEPARTMENT_LABELS[slug] : String(value);
}
