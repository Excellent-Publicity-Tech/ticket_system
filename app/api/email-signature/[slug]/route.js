import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { createAuditLog } from '@/lib/audit';
import { rateLimit } from '@/lib/rate-limit';
import { findSignature } from '@/lib/email-signature-store';
import {
    cloudinaryConfigured,
    deleteSignatureImage,
    readSignatureFile,
    uploadSignatureCard,
} from '@/lib/signature-upload';

/**
 * PUT /api/email-signature/[slug]
 * multipart/form-data: file
 *
 * Public: replaces the image of an existing signature, live immediately and with
 * no check on who is asking. That is a deliberate product decision, so the route
 * keeps every change reversible instead:
 *   - the new image gets its own URL. The previous one is never overwritten or
 *     deleted, so signatures already pasted into a mail client do not change.
 *   - the previous image is written to the audit log.
 */
export async function PUT(request, { params }) {
    if (!cloudinaryConfigured()) {
        return NextResponse.json({ error: 'Image hosting is not configured on the server.' }, { status: 500 });
    }

    try {
        const ip = request.headers.get('x-forwarded-for') || 'anon';
        const limit = await rateLimit(`signature-replace:${ip}`, 10, 10 * 60_000);
        if (!limit.success) {
            return NextResponse.json({ error: 'Too many changes. Please wait a few minutes.' }, { status: 429 });
        }

        const { slug } = await params;
        const person = await findSignature(slug);
        if (!person) return NextResponse.json({ error: 'That signature does not exist.' }, { status: 404 });

        const formData = await request.formData().catch(() => null);
        const file = await readSignatureFile(formData?.get('file'));
        if (file.error) return NextResponse.json({ error: file.error }, { status: file.status });

        const card = await uploadSignatureCard(file.buffer, `${person.slug}-${randomBytes(4).toString('hex')}`);
        if (card.error) return NextResponse.json({ error: card.error }, { status: card.status });

        try {
            await prisma.emailSignature.upsert({
                where: { slug: person.slug },
                create: { slug: person.slug, name: person.name, ...card.image },
                update: { ...card.image, uploadedById: null },
            });
        } catch (error) {
            await deleteSignatureImage(card.image.publicId);
            throw error;
        }

        await createAuditLog({
            entityType: 'EmailSignature',
            entityId: person.slug,
            action: 'UPDATE',
            changes: { image: { from: person.imageUrl || person.file, to: card.image.imageUrl } },
            userId: null,
            metadata: { source: 'public signature page', ip },
        });

        return NextResponse.json({ slug: person.slug });
    } catch (error) {
        console.error('Signature replace failed:', error);
        return NextResponse.json({ error: 'Could not save the signature. Please try again.' }, { status: 500 });
    }
}
