/**
 * Single source of truth for department options.
 *
 * These values are what get written to `User.department`, so the list here
 * must stay in sync with whatever the setup form offers — previously this
 * list was copy-pasted into four files with drifting labels, which made the
 * same user read differently on the team roster vs. their profile.
 */

export const DEPARTMENTS = [
    { value: 'accounts', label: 'Accounts Team' },
    { value: 'design', label: 'Designer Team' },
    { value: 'it', label: 'IT Team' },
    { value: 'hr', label: 'HR' },
    { value: 'coders', label: 'Coders' },
    { value: 'management', label: 'Main Sir — CEO / Founder / Partner' },
    { value: 'sales', label: 'Sales Team' },
    { value: 'marketing', label: 'Marketing Team' },
    { value: 'support', label: 'Support Team' },
    { value: 'operations', label: 'Operations' },
    { value: 'finance', label: 'Finance' },
    { value: 'legal', label: 'Legal' },
    { value: 'other', label: 'Other' },
];

export const DEPARTMENT_LABELS = Object.fromEntries(
    DEPARTMENTS.map((d) => [d.value, d.label]),
);

/**
 * Label for a stored department value. CSV imports can write free text
 * (e.g. "Engineering") that isn't one of our slugs — show it as-is rather
 * than blanking the cell.
 */
export function getDepartmentLabel(value) {
    if (!value) return '';
    return DEPARTMENT_LABELS[value] || String(value);
}
