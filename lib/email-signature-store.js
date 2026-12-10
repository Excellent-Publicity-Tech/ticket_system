// Server-side source of truth for "which signatures exist".
//
// Two layers, merged here so every page and API sees the same list:
//   1. lib/email-signatures.js — generated at build time from the files in
//      public/Email Signature/ (see scripts/gen-signatures.mjs).
//   2. the EmailSignature table — uploaded from a person's team page.
//
// A DB row with the same slug replaces the file entry, so uploading over
// someone's existing signature swaps the image everywhere without touching the
// repo. Every reader must go through this module rather than importing
// SIGNATURES directly, otherwise uploads stay invisible.

import { prisma } from '@/lib/prisma';
import { SIGNATURES } from '@/lib/email-signatures';

// Same rule gen-signatures.mjs and the report page use, so a person's name maps
// to the same slug in all three places.
export function signatureSlugify(name) {
    return String(name || '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
}

function fromFile(entry) {
    return { ...entry, imageUrl: null, width: null, height: null, source: 'file' };
}

function fromRow(row) {
    return {
        name: row.name,
        slug: row.slug,
        file: null,
        imageUrl: row.imageUrl,
        width: row.width ?? null,
        height: row.height ?? null,
        source: 'upload',
    };
}

async function uploadedSignatures() {
    try {
        return await prisma.emailSignature.findMany({ orderBy: { name: 'asc' } });
    } catch (error) {
        // The table is missing until the migration runs. Degrade to the
        // file-based list instead of taking down the signature pages.
        console.error('Could not read uploaded signatures:', error);
        return [];
    }
}

/**
 * Every signature, file-based and uploaded, sorted by name.
 * Uploaded entries win on slug collision.
 */
export async function getAllSignatures() {
    const bySlug = new Map(SIGNATURES.map((entry) => [entry.slug, fromFile(entry)]));
    for (const row of await uploadedSignatures()) {
        bySlug.set(row.slug, fromRow(row));
    }
    return [...bySlug.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** One signature by slug, or null. */
export async function findSignature(slug) {
    if (!slug) return null;

    try {
        const row = await prisma.emailSignature.findUnique({ where: { slug } });
        if (row) return fromRow(row);
    } catch (error) {
        console.error('Could not read uploaded signature:', error);
    }

    const entry = SIGNATURES.find((p) => p.slug === slug);
    if (entry) return fromFile(entry);

    // Files once named "Name.jpg.jpeg" produced slugs like "neha-chauhan-jpg".
    // They were renamed to "Name.jpg", but users and sent links still carry the
    // old slug, so map it to the current one.
    if (slug.endsWith('-jpg')) return findSignature(slug.slice(0, -4));
    return null;
}

/** True when `slug` names a signature that actually exists. */
export async function signatureExists(slug) {
    return Boolean(await findSignature(slug));
}
