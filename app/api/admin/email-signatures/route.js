import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/session';
import { rateLimit } from '@/lib/rate-limit';
import { signatureSlugify } from '@/lib/email-signature-store';
import { cloudinaryConfigured, uploadSignatureImage } from '@/lib/signature-upload';

// Signature cards are small; anything bigger is a wrong file, not a big one.
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];

/**
 * POST /api/admin/email-signatures
 * multipart/form-data: file, name, [slug], [userId]
 *
 * Uploads a signature image to Cloudinary and records it in EmailSignature, so
 * it shows up in every signature picker. When `userId` is given the signature is
 * also assigned to that person in the same request.
 *
 * Posting with a slug that already exists replaces that signature's image —
 * that is how "change the signature" works, for uploaded and generated ones
 * alike (a DB row shadows the build-time file entry).
 */
export async function POST(request) {
    const user = await getCurrentUser();

    if (!user || (user.role !== 'ADMIN' && user.role !== 'AGENT')) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    if (!cloudinaryConfigured()) {
        return NextResponse.json(
            { error: 'Cloudinary is not configured on the server. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET.' },
            { status: 500 },
        );
    }

    try {
        const limit = await rateLimit(`signature-upload:${user.id}`, 20, 10 * 60_000);
        if (!limit.success) {
            return NextResponse.json({ error: 'Upload limit reached. Please wait a few minutes.' }, { status: 429 });
        }

        const formData = await request.formData();
        const file = formData.get('file');
        const name = String(formData.get('name') || '').trim();
        const userId = String(formData.get('userId') || '').trim();
        const slug = signatureSlugify(formData.get('slug') || name);

        if (!file || typeof file.arrayBuffer !== 'function') {
            return NextResponse.json({ error: 'Choose a signature image to upload.' }, { status: 400 });
        }
        if (!name) {
            return NextResponse.json({ error: 'Enter the name this signature belongs to.' }, { status: 400 });
        }
        if (!slug) {
            return NextResponse.json({ error: 'That name has no letters or numbers to build a link from.' }, { status: 400 });
        }
        if (!ALLOWED_TYPES.includes(file.type)) {
            return NextResponse.json({ error: 'Use a JPG, PNG, GIF or WebP image.' }, { status: 415 });
        }
        if (file.size > MAX_UPLOAD_BYTES) {
            return NextResponse.json(
                { error: `Image is too large. Max size is ${MAX_UPLOAD_BYTES / (1024 * 1024)} MB.` },
                { status: 413 },
            );
        }

        const buffer = Buffer.from(await file.arrayBuffer());
        const result = await uploadSignatureImage(buffer, slug);

        const record = {
            name,
            imageUrl: result.secure_url,
            publicId: result.public_id,
            width: result.width ?? null,
            height: result.height ?? null,
            uploadedById: user.id,
        };

        const signature = await prisma.emailSignature.upsert({
            where: { slug },
            create: { slug, ...record },
            update: record,
        });

        // Assigning in the same request keeps the form to one action: pick a
        // file, upload, done — no second "now assign it" step.
        if (userId) {
            await prisma.user.update({ where: { id: userId }, data: { signatureSlug: slug } });
        }

        return NextResponse.json({ signature, assignedTo: userId || null });
    } catch (error) {
        console.error('Signature upload failed:', error);
        return NextResponse.json({ error: 'Upload failed. Please try again.' }, { status: 500 });
    }
}

/**
 * GET /api/admin/email-signatures
 * Uploaded signatures only — the generated ones come from lib/email-signatures.js.
 */
export async function GET() {
    const user = await getCurrentUser();

    if (!user || (user.role !== 'ADMIN' && user.role !== 'AGENT')) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const signatures = await prisma.emailSignature.findMany({ orderBy: { name: 'asc' } });
    return NextResponse.json({ signatures });
}
