// Cloudinary upload shared by the routes that add or replace signatures: the staff
// one (/api/admin/email-signatures) and the public ones (/api/email-signature/...).

import { v2 as cloudinary } from 'cloudinary';
import { isCardShaped } from '@/lib/signature-card';

const MAX_PUBLIC_UPLOAD_BYTES = 10 * 1024 * 1024;

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
});

export function cloudinaryConfigured() {
    return Boolean(
        process.env.CLOUDINARY_CLOUD_NAME &&
        process.env.CLOUDINARY_API_KEY &&
        process.env.CLOUDINARY_API_SECRET,
    );
}

function uploadFolder() {
    const folder = (process.env.CLOUDINARY_SIGNATURE_FOLDER || 'email-signatures').replace(/^\/+|\/+$/g, '');
    // Same guard the upload script uses — the value becomes part of a public ID.
    return /^[a-zA-Z0-9/_-]+$/.test(folder) ? folder : 'email-signatures';
}

/** Uploads to <folder>/uploaded/<id>, replacing whatever is already there. */
export function uploadSignatureImage(buffer, id) {
    return new Promise((resolve, reject) => {
        cloudinary.uploader
            .upload_stream(
                {
                    public_id: `${uploadFolder()}/uploaded/${id}`,
                    resource_type: 'image',
                    // Overwrite so replacing a signature keeps one stable URL
                    // instead of orphaning the previous asset.
                    overwrite: true,
                    invalidate: true,
                },
                (error, uploaded) => (error ? reject(error) : resolve(uploaded)),
            )
            .end(buffer);
    });
}

/** Removes an image that ended up unused. Never throws: a stray file is harmless. */
export async function deleteSignatureImage(publicId) {
    try {
        await cloudinary.uploader.destroy(publicId, { invalidate: true });
    } catch (error) {
        console.error('Could not remove unused signature image:', error);
    }
}

// Goes by content, not the declared type, which the sender controls.
function isImage(buffer) {
    const start = buffer.toString('latin1', 0, 12);
    return (
        start.startsWith('\x89PNG\r\n\x1a\n') ||
        start.startsWith('\xff\xd8\xff') ||
        (start.startsWith('RIFF') && start.endsWith('WEBP'))
    );
}

/** Checks a file sent to a public route. Returns { buffer } or { error, status }. */
export async function readSignatureFile(file) {
    if (!file || typeof file.arrayBuffer !== 'function') {
        return { error: 'The signature image is missing.', status: 400 };
    }
    if (file.size > MAX_PUBLIC_UPLOAD_BYTES) {
        return { error: 'The signature image is too large.', status: 413 };
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    if (!isImage(buffer)) return { error: 'Use a JPG, PNG or WebP image.', status: 415 };
    return { buffer };
}

/**
 * Uploads a full signature card, refusing anything that is not card-shaped.
 * Returns { image } holding the EmailSignature image columns, or { error, status }.
 */
export async function uploadSignatureCard(buffer, id) {
    const uploaded = await uploadSignatureImage(buffer, id);
    if (!isCardShaped(uploaded.width, uploaded.height)) {
        await deleteSignatureImage(uploaded.public_id);
        return { error: 'That image is not shaped like a signature. Upload the full wide card.', status: 415 };
    }
    return {
        image: {
            imageUrl: uploaded.secure_url,
            publicId: uploaded.public_id,
            width: uploaded.width,
            height: uploaded.height,
        },
    };
}
