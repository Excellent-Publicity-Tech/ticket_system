import { v2 as cloudinary } from 'cloudinary';
import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/session';
import { rateLimit } from '@/lib/rate-limit';

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
});

// This endpoint is public (hit by the unauthenticated QR report page too),
// so keep a server-side ceiling even though the client already checks —
// a caller hitting the API directly shouldn't be able to push arbitrarily
// large files. Keep in sync with MAX_FILE_SIZE_MB in ReportClient.js.
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;

export async function POST(request) {
    try {
        const user = await getCurrentUser();
        const identifier = user ? user.id : (request.headers.get('x-forwarded-for') || 'anonymous');

        // --- Rate Limiting (20 uploads per 10 minutes) ---
        const ratelimit = await rateLimit(`upload:${identifier}`, 20, 10 * 60000);
        if (!ratelimit.success) {
            return NextResponse.json(
                { error: 'Upload limit reached. Please wait a few minutes.' },
                { status: 429 }
            );
        }

        const formData = await request.formData();
        const file = formData.get('file');

        if (!file) {
            return NextResponse.json({ error: 'No file provided' }, { status: 400 });
        }

        if (file.size > MAX_UPLOAD_BYTES) {
            return NextResponse.json(
                { error: `File is too large. Max size is ${MAX_UPLOAD_BYTES / (1024 * 1024)} MB.` },
                { status: 413 },
            );
        }

        const arrayBuffer = await file.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);

        const result = await new Promise((resolve, reject) => {
            cloudinary.uploader.upload_stream(
                // 'auto' detects image vs. video vs. raw — required for video
                // uploads to process correctly (the default 'image' resource
                // type rejects video files).
                { folder: 'ticket_system_uploads', resource_type: 'auto' },
                (error, result) => {
                    if (error) {
                        reject(error);
                    } else {
                        resolve(result);
                    }
                }
            ).end(buffer);
        });

        return NextResponse.json({ url: result.secure_url });
    } catch (error) {
        console.error('Upload failed:', error);
        return NextResponse.json({ error: 'Upload failed' }, { status: 500 });
    }
}
