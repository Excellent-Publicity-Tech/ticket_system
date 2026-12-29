import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { rateLimit } from '@/lib/rate-limit';
import { findSignature, signatureSlugify } from '@/lib/email-signature-store';
import {
    cloudinaryConfigured,
    deleteSignatureImage,
    readSignatureFile,
    uploadSignatureCard,
} from '@/lib/signature-upload';
import { MAX_SAME_NAME, numberedName } from '@/lib/signature-card';

const MAX_NAME_LENGTH = 80;
// Would be hidden behind the /email-signature/create page itself.
const RESERVED_SLUGS = ['create'];

// The first unused "Name", "Name (2)", "Name (3)"... Only the plain name is
// considered unless the person asked for an additional signature.
async function freeName(name, allowAnother) {
    for (let n = 1; n <= (allowAnother ? MAX_SAME_NAME : 1); n += 1) {
        const candidate = numberedName(name, n);
        const slug = signatureSlugify(candidate);
        if (!(await findSignature(slug))) return { name: candidate, slug };
    }
    return null;
}

function alreadyExists(name, slug) {
    return NextResponse.json(
        { error: `${name} already has a signature. Refresh the page to add another one.`, slug },
        { status: 409 },
    );
}

/**
 * POST /api/email-signature/create
 * multipart/form-data: file, name, [another]
 *
 * `file` is either the card drawn by the page or a finished one from a designer.
 * `another=1` adds a further signature under a name that is already taken.
 *
 * Public: backs the no-login /email-signature/create page, and the result is live
 * immediately. This route only ever ADDS a signature, so a repeated name cannot
 * replace someone by accident. PUT /api/email-signature/[slug] does that on purpose.
 */
export async function POST(request) {
    if (!cloudinaryConfigured()) {
        return NextResponse.json({ error: 'Image hosting is not configured on the server.' }, { status: 500 });
    }

    try {
        const ip = request.headers.get('x-forwarded-for') || 'anon';
        const limit = await rateLimit(`signature-create:${ip}`, 10, 10 * 60_000);
        if (!limit.success) {
            return NextResponse.json({ error: 'Too many uploads. Please wait a few minutes.' }, { status: 429 });
        }

        const formData = await request.formData().catch(() => null);
        const name = String(formData?.get('name') || '').replace(/\s+/g, ' ').trim();
        const slug = signatureSlugify(name);

        if (!slug || name.length > MAX_NAME_LENGTH || RESERVED_SLUGS.includes(slug)) {
            return NextResponse.json({ error: 'Enter your full name in English letters.' }, { status: 400 });
        }
        const file = await readSignatureFile(formData?.get('file'));
        if (file.error) return NextResponse.json({ error: file.error }, { status: file.status });

        const free = await freeName(name, formData.get('another') === '1');
        if (!free) return alreadyExists(name, slug);

        // A random suffix keeps two people submitting the same name at once from
        // writing to the same asset. The unique slug below decides who wins.
        const card = await uploadSignatureCard(file.buffer, `${free.slug}-${randomBytes(4).toString('hex')}`);
        if (card.error) return NextResponse.json({ error: card.error }, { status: card.status });

        try {
            await prisma.emailSignature.create({
                data: { slug: free.slug, name: free.name, ...card.image },
            });
        } catch (error) {
            await deleteSignatureImage(card.image.publicId);
            if (error?.code === 'P2002') return alreadyExists(free.name, free.slug);
            throw error;
        }

        return NextResponse.json({ slug: free.slug }, { status: 201 });
    } catch (error) {
        console.error('Signature create failed:', error);
        return NextResponse.json({ error: 'Could not save the signature. Please try again.' }, { status: 500 });
    }
}
