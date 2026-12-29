'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ImagePlus, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import {
    CARD_HEIGHT,
    CARD_TEMPLATE,
    CARD_WIDTH,
    COMPANY_EMAIL_DOMAIN,
    MAX_SAME_NAME,
    drawSignatureCard,
    isCardShaped,
    isStandardCard,
    numberedName,
} from '@/lib/signature-card';
import { signatureImageFor } from './SignaturePanel';

const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const PHOTO_MAX_MB = 15;
const FINISHED_MAX_MB = 10;
const DEFAULT_CROP = { zoom: 1, x: 50, y: 20 };

const CREATE_MODES = [
    { key: 'make', label: 'Make one from my photo' },
    { key: 'upload', label: 'I already have the image' },
];
const EDIT_MODES = [
    { key: 'make', label: 'Change photo or details' },
    { key: 'upload', label: 'Replace with an image' },
];

const FIELDS = [
    { key: 'firstName', label: 'First name', placeholder: 'Shlesha', maxLength: 30, autoComplete: 'given-name' },
    { key: 'lastName', label: 'Last name', placeholder: 'Patel', maxLength: 40, autoComplete: 'family-name' },
    { key: 'title', label: 'Job title', placeholder: 'Media Manager', maxLength: 60, autoComplete: 'organization-title', wide: true },
    { key: 'phone', label: 'Phone', placeholder: '98765 43210', maxLength: 20, autoComplete: 'tel', type: 'tel' },
    { key: 'email', label: 'Work email', placeholder: `you@${COMPANY_EMAIL_DOMAIN}`, maxLength: 80, autoComplete: 'email', type: 'email' },
];

const CROP_CONTROLS = [
    { key: 'zoom', label: 'Zoom', min: 1, max: 3, step: 0.01 },
    { key: 'x', label: 'Left / right', min: 0, max: 100, step: 1 },
    { key: 'y', label: 'Up / down', min: 0, max: 100, step: 1 },
];

const inputClass =
    'w-full rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-900 outline-none focus:ring-2 focus:ring-[#7a1f5c]/40 dark:border-neutral-700 dark:bg-neutral-950 dark:text-white';

// Same rule as signatureSlugify() on the server, which cannot be imported here
// because that module also loads Prisma.
function slugify(name) {
    return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function loadImage(src) {
    return new Promise((resolve, reject) => {
        const image = new Image();
        // Without this the browser refuses to export a canvas that contains an
        // image from Cloudinary.
        image.crossOrigin = 'anonymous';
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Could not load image'));
        image.src = src;
    });
}

// "Man Navlakha (2)" -> the first and last name to print on the card.
function splitName(name = '') {
    const [firstName = '', ...rest] = name.replace(/\s*\(\d+\)$/, '').split(' ');
    return { firstName, lastName: rest.join(' ') };
}

function findNameProblem(details) {
    if (!details.firstName.trim()) return 'Enter your first name.';
    if (!details.lastName.trim()) return 'Enter your last name.';
    return null;
}

function findDetailsProblem(details) {
    const nameProblem = findNameProblem(details);
    if (nameProblem) return nameProblem;
    if (!details.title.trim()) return 'Enter your job title.';
    if (!/^\+?[\d\s()-]+$/.test(details.phone.trim()) || details.phone.replace(/\D/g, '').length < 8) {
        return 'Enter a valid phone number.';
    }
    const [mailbox, domain, ...rest] = details.email.trim().toLowerCase().split('@');
    if (!/^[a-z0-9._+-]+$/.test(mailbox) || domain !== COMPANY_EMAIL_DOMAIN || rest.length) {
        return `Use your @${COMPANY_EMAIL_DOMAIN} email.`;
    }
    return null;
}

/**
 * Creates a signature, or edits the one given as `person`.
 * `takenSlugs` is only needed when creating.
 */
export default function SignatureForm({ person = null, takenSlugs = [], fontFamily }) {
    const router = useRouter();
    const canvasRef = useRef(null);
    const [mode, setMode] = useState('make');
    const [template, setTemplate] = useState(null);
    const [current, setCurrent] = useState(null); // the existing card, when parts of it can be kept
    const [changeDetails, setChangeDetails] = useState(false);
    const [finished, setFinished] = useState(null); // { file, url }
    const [photo, setPhoto] = useState(null);
    const [crop, setCrop] = useState(DEFAULT_CROP);
    const [details, setDetails] = useState({ ...splitName(person?.name), title: '', phone: '', email: '' });
    const [anotherFor, setAnotherFor] = useState(null); // slug the person agreed to add to
    const [saving, setSaving] = useState(false);

    const fullName = `${details.firstName} ${details.lastName}`.replace(/\s+/g, ' ').trim();
    const slug = slugify(fullName);
    const taken = !person && takenSlugs.includes(slug);
    const another = taken && anotherFor === slug;
    let nextName = null;
    for (let n = 2; taken && !nextName && n <= MAX_SAME_NAME; n += 1) {
        const candidate = numberedName(fullName, n);
        if (!takenSlugs.includes(slugify(candidate))) nextName = candidate;
    }
    // Nothing to keep on a new card, so its details are always needed.
    const drawDetails = !current || changeDetails;
    const fields = mode === 'upload' ? (person ? [] : FIELDS.slice(0, 2)) : drawDetails ? FIELDS : [];

    // Canvas text silently falls back to another font unless the real one has
    // finished loading, so wait for every weight before drawing the first card.
    useEffect(() => {
        let cancelled = false;
        Promise.all([
            loadImage(CARD_TEMPLATE),
            // An unreadable or unusual existing card just means starting fresh.
            person ? loadImage(signatureImageFor(window.location.origin, person)).catch(() => null) : null,
            ...[200, 400, 700].map((weight) => document.fonts.load(`${weight} 40px ${fontFamily}`)),
        ])
            .then(([templateImage, card]) => {
                if (cancelled) return;
                if (card && isStandardCard(card.naturalWidth, card.naturalHeight)) setCurrent(card);
                setTemplate(templateImage);
            })
            .catch(() => toast.error('Could not load the signature design. Please refresh the page.'));
        return () => {
            cancelled = true;
        };
    }, [person, fontFamily]);

    useEffect(() => {
        if (!template || !canvasRef.current) return;
        drawSignatureCard(canvasRef.current, {
            template,
            current,
            photo,
            crop,
            details: drawDetails ? details : null,
            fontFamily,
        });
    }, [mode, template, current, photo, crop, drawDetails, details, fontFamily]);

    async function pickImage(event) {
        const file = event.target.files?.[0];
        event.target.value = ''; // so choosing the same file again still fires
        if (!file) return;
        const maxMb = mode === 'make' ? PHOTO_MAX_MB : FINISHED_MAX_MB;
        if (!PHOTO_TYPES.includes(file.type)) {
            toast.error('Use a JPG, PNG or WebP image.');
            return;
        }
        if (file.size > maxMb * 1024 * 1024) {
            toast.error(`Image is too large. Max size is ${maxMb} MB.`);
            return;
        }

        const url = URL.createObjectURL(file);
        try {
            const image = await loadImage(url);
            await image.decode();
            if (mode === 'make') {
                setPhoto(image);
                setCrop(DEFAULT_CROP);
            } else if (isCardShaped(image.naturalWidth, image.naturalHeight)) {
                setFinished({ file, url });
            } else {
                URL.revokeObjectURL(url);
                toast.error('That image is not shaped like a signature. Upload the full wide card.');
            }
        } catch {
            URL.revokeObjectURL(url);
            toast.error('That image could not be opened. Try another one.');
        }
    }

    function findProblem() {
        if (mode === 'upload') {
            if (!finished) return 'Choose your signature image.';
            return person ? null : findNameProblem(details);
        }
        if (!photo && !current) return 'Add your photo.';
        if (drawDetails) return findDetailsProblem(details);
        return photo ? null : 'Choose a new photo, or tick the box to change the details.';
    }

    async function submit(event) {
        event.preventDefault();
        const problem = findProblem();
        if (problem) {
            toast.error(problem);
            return;
        }

        setSaving(true);
        try {
            const blob =
                mode === 'upload'
                    ? finished.file
                    : await new Promise((resolve) => canvasRef.current.toBlob(resolve, 'image/png'));
            if (!blob) throw new Error('Canvas export failed');

            const body = new FormData();
            body.append('file', blob, 'signature');
            if (!person) body.append('name', fullName);
            if (another) body.append('another', '1');

            const res = person
                ? await fetch(`/api/email-signature/${person.slug}`, { method: 'PUT', body })
                : await fetch('/api/email-signature/create', { method: 'POST', body });
            const data = await res.json();
            if (!res.ok) {
                toast.error(data.error || 'Could not save the signature.');
                setSaving(false);
                return;
            }
            toast.success(
                person
                    ? 'Signature updated. Copy it into Gmail or Outlook again to use it.'
                    : 'Your signature is ready. Copy it into Gmail or Outlook.',
            );
            router.push(`/email-signature/${data.slug}`);
        } catch {
            toast.error('Could not save the signature. Check your connection and try again.');
            setSaving(false);
        }
    }

    return (
        <div className="min-h-screen bg-gray-50 px-4 py-10 dark:bg-neutral-950">
            <div className="mx-auto max-w-3xl">
                <Link
                    href={person ? `/email-signature/${person.slug}` : '/email-signature'}
                    className="mb-4 inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800 dark:hover:text-white"
                >
                    <ArrowLeft size={14} /> {person ? 'Back to signature' : 'Find an existing signature'}
                </Link>
                <h1 className="text-2xl font-bold text-gray-900 md:text-3xl dark:text-white">
                    {person ? `Edit ${person.name}'s signature` : 'Create your email signature'}
                </h1>
                <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
                    {person
                        ? 'Change the photo, the details or both, or replace the whole image. The name in the list and the page link stay the same.'
                        : 'Make a new one from your photo, or upload one that is already designed. The preview is exactly what will be saved.'}
                </p>

                <div role="group" aria-label="How to add your signature" className="mt-5 grid grid-cols-2 gap-1 rounded-lg bg-gray-200/70 p-1 dark:bg-neutral-900">
                    {(person ? EDIT_MODES : CREATE_MODES).map(({ key, label }) => (
                        <button
                            key={key}
                            type="button"
                            aria-pressed={mode === key}
                            onClick={() => setMode(key)}
                            className={`rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                                mode === key
                                    ? 'bg-white text-[#7a1f5c] shadow-sm dark:bg-neutral-700 dark:text-white'
                                    : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white'
                            }`}
                        >
                            {label}
                        </button>
                    ))}
                </div>

                <div className="sticky top-0 z-10 -mx-4 bg-gray-50 px-4 py-4 dark:bg-neutral-950">
                    {mode === 'make' ? (
                        <canvas
                            ref={canvasRef}
                            width={CARD_WIDTH}
                            height={CARD_HEIGHT}
                            role="img"
                            aria-label="Signature preview"
                            className="block h-auto w-full rounded-lg border border-gray-200 bg-white dark:border-neutral-800"
                        />
                    ) : finished ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                            src={finished.url}
                            alt="Signature preview"
                            className="block h-auto w-full rounded-lg border border-gray-200 bg-white dark:border-neutral-800"
                        />
                    ) : (
                        <div
                            style={{ aspectRatio: `${CARD_WIDTH} / ${CARD_HEIGHT}` }}
                            className="flex w-full items-center justify-center rounded-lg border border-dashed border-gray-300 text-sm text-gray-500 dark:border-neutral-700 dark:text-gray-400"
                        >
                            Your signature will show here
                        </div>
                    )}
                </div>

                <form
                    onSubmit={submit}
                    noValidate
                    className="grid gap-6 rounded-xl border border-gray-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900"
                >
                    <div className="grid gap-3">
                        <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-gray-300 px-4 py-4 text-sm font-medium text-gray-700 focus-within:ring-2 focus-within:ring-[#7a1f5c]/40 hover:border-[#7a1f5c] hover:text-[#7a1f5c] dark:border-neutral-700 dark:text-gray-200 dark:hover:text-pink-400">
                            <ImagePlus size={18} />
                            {mode === 'make'
                                ? photo ? 'Change photo' : current ? 'Choose a new photo' : 'Choose your photo'
                                : finished ? 'Change signature image' : 'Choose your signature image'}
                            <input type="file" accept={PHOTO_TYPES.join(',')} onChange={pickImage} className="sr-only" />
                        </label>
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                            {mode === 'make'
                                ? `JPG, PNG or WebP, up to ${PHOTO_MAX_MB} MB. A head-and-shoulders photo on a plain white background matches everyone else's.`
                                : `JPG, PNG or WebP, up to ${FINISHED_MAX_MB} MB. Upload the full wide card, not just the photo.`}
                        </p>
                        {mode === 'make' && photo && (
                            <div className="grid gap-4 sm:grid-cols-3">
                                {CROP_CONTROLS.map(({ key, label, ...range }) => (
                                    <label key={key} className="grid gap-2 text-xs font-medium text-gray-500 dark:text-gray-400">
                                        {label}
                                        <input
                                            type="range"
                                            {...range}
                                            value={crop[key]}
                                            onChange={(event) => setCrop({ ...crop, [key]: Number(event.target.value) })}
                                            className="h-2 w-full cursor-pointer accent-[#7a1f5c]"
                                        />
                                    </label>
                                ))}
                            </div>
                        )}
                    </div>

                    {mode === 'make' && current && (
                        <label className="flex cursor-pointer items-start gap-2 text-sm text-gray-700 dark:text-gray-200">
                            <input
                                type="checkbox"
                                checked={changeDetails}
                                onChange={(event) => setChangeDetails(event.target.checked)}
                                className="mt-0.5 h-4 w-4 accent-[#7a1f5c]"
                            />
                            Change the name, job title, phone or email too (fill in all of them)
                        </label>
                    )}

                    <div className="grid gap-4 empty:hidden sm:grid-cols-2">
                        {fields.map(({ key, label, wide, type = 'text', ...input }) => (
                            <label
                                key={key}
                                className={`grid gap-1.5 text-xs font-medium text-gray-600 dark:text-gray-300 ${wide ? 'sm:col-span-2' : ''}`}
                            >
                                {label}
                                <input
                                    type={type}
                                    name={key}
                                    {...input}
                                    value={details[key]}
                                    onChange={(event) => setDetails({ ...details, [key]: event.target.value })}
                                    className={inputClass}
                                />
                            </label>
                        ))}
                    </div>

                    {taken && (
                        <div className="grid gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                            <p>
                                {fullName} already has a signature.{' '}
                                <Link href={`/email-signature/${slug}`} className="font-semibold underline">
                                    Open it
                                </Link>
                                {' '}or{' '}
                                <Link href={`/email-signature/${slug}/edit`} className="font-semibold underline">
                                    edit it
                                </Link>
                                .
                            </p>
                            {nextName && (
                                <label className="flex cursor-pointer items-start gap-2">
                                    <input
                                        type="checkbox"
                                        checked={another}
                                        onChange={(event) => setAnotherFor(event.target.checked ? slug : null)}
                                        className="mt-0.5 h-4 w-4 accent-[#7a1f5c]"
                                    />
                                    <span>
                                        Add another one, listed as <b>{nextName}</b>. The existing signature stays as it is.
                                    </span>
                                </label>
                            )}
                        </div>
                    )}

                    <button
                        type="submit"
                        disabled={saving || (taken && !another) || (mode === 'make' && !template)}
                        className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#7a1f5c] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#651a4c] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        {saving && <Loader2 size={16} className="animate-spin" />}
                        {saving
                            ? 'Saving…'
                            : person
                                ? mode === 'make' ? 'Save changes' : 'Replace signature'
                                : mode === 'make' ? 'Create signature' : 'Upload signature'}
                    </button>
                </form>
            </div>
        </div>
    );
}
