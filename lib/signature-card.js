// Draws a person's signature card on a canvas.
//
// public/signature-template.png is the standard card with the photo, name, title
// and contact text blanked out. Everything here is positioned in that image's own
// pixels, so if the template is ever redesigned these numbers move with it.

export const CARD_WIDTH = 1901;
export const CARD_HEIGHT = 448;
export const CARD_TEMPLATE = '/signature-template.png';
export const COMPANY_EMAIL_DOMAIN = 'excellentpublicity.com';

// Signatures are shown as a wide strip in emails, so an image that is far from
// the card's 4.2:1 shape is a wrong file (usually the photo on its own).
export function isCardShaped(width, height) {
    const ratio = width / height;
    return width >= 600 && ratio >= 3 && ratio <= 6;
}

// True when an existing signature uses the standard layout, so parts of it can be
// kept while the rest is redrawn.
export function isStandardCard(width, height) {
    return Math.abs(width / height / (CARD_WIDTH / CARD_HEIGHT) - 1) < 0.02;
}

// How the nth signature under one name is listed: "Man Navlakha (2)".
export const MAX_SAME_NAME = 9;
export function numberedName(name, n) {
    return n > 1 ? `${name} (${n})` : name;
}

const MAROON = '#510c3c';
// Includes the half-covered pixel row at the bottom edge, or a replaced photo leaves a
// faint line of the old one there.
const PHOTO = { x: 12, y: 0, width: 300, height: 384 };
const TEXT_X = 380;
const CONTACT_X = 419;

// "9898909617" -> "+91 98989 09617". Anything that is not a plain Indian mobile
// number is left the way it was typed.
export function formatPhone(value) {
    const typed = String(value || '').trim();
    const digits = typed.replace(/\D/g, '');
    const local =
        digits.length === 10 && !typed.startsWith('+')
            ? digits
            : digits.length === 12 && digits.startsWith('91')
                ? digits.slice(2)
                : null;
    return local ? `+91 ${local.slice(0, 5)} ${local.slice(5)}` : typed;
}

// Largest size up to `size` at which the text still fits before the diagonal.
function fitFont(ctx, text, weight, size, family, maxWidth) {
    ctx.font = `${weight} ${size}px ${family}`;
    const width = ctx.measureText(text).width;
    if (width > maxWidth) ctx.font = `${weight} ${(size * maxWidth) / width}px ${family}`;
}

// Cover the photo area, then apply zoom. `x` and `y` (0-100) choose which part of
// the overflow is visible, like CSS object-position.
function drawPhoto(ctx, photo, { zoom, x, y }) {
    const scale =
        Math.max(PHOTO.width / photo.naturalWidth, PHOTO.height / photo.naturalHeight) * zoom;
    const width = photo.naturalWidth * scale;
    const height = photo.naturalHeight * scale;

    ctx.save();
    ctx.beginPath();
    ctx.rect(PHOTO.x, PHOTO.y, PHOTO.width, PHOTO.height);
    ctx.clip();
    // Hides the previous photo behind a cut-out with a transparent background.
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(PHOTO.x, PHOTO.y, PHOTO.width, PHOTO.height);
    ctx.drawImage(
        photo,
        PHOTO.x + (PHOTO.width - width) * (x / 100),
        PHOTO.y + (PHOTO.height - height) * (y / 100),
        width,
        height,
    );
    ctx.restore();
}

// Copy the photo area across from an existing card, whatever size it was saved at.
function keepPhoto(ctx, card) {
    const sx = card.naturalWidth / CARD_WIDTH;
    const sy = card.naturalHeight / CARD_HEIGHT;
    const { x, y, width, height } = PHOTO;
    ctx.drawImage(card, x * sx, y * sy, width * sx, height * sy, x, y, width, height);
}

/**
 * `current` is the signature being edited, if any. Without a new `photo` its photo
 * is kept, and with `details` null its text is kept exactly as designed.
 */
export function drawSignatureCard(canvas, { template, current, photo, crop, details, fontFamily }) {
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(details ? template : current, 0, 0, CARD_WIDTH, CARD_HEIGHT);

    if (photo) drawPhoto(ctx, photo, crop);
    else if (current) keepPhoto(ctx, current);

    // The notch pointing from the maroon panel into the photo.
    ctx.fillStyle = MAROON;
    ctx.beginPath();
    ctx.moveTo(313, 79);
    ctx.lineTo(290, 100.5);
    ctx.lineTo(313, 122);
    ctx.fill();

    if (!details) return;

    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'alphabetic';

    // First name and surname share one line, so they shrink together.
    const first = details.firstName.trim().toUpperCase();
    const last = details.lastName.trim().toUpperCase();
    const measure = (scale) => {
        ctx.font = `700 ${71 * scale}px ${fontFamily}`;
        const firstWidth = ctx.measureText(first).width;
        ctx.font = `200 ${43 * scale}px ${fontFamily}`;
        return { firstWidth, total: firstWidth + (last ? 20 * scale + ctx.measureText(last).width : 0) };
    };
    const scale = Math.min(1, 690 / measure(1).total);
    const { firstWidth } = measure(scale);
    ctx.font = `700 ${71 * scale}px ${fontFamily}`;
    ctx.fillText(first, TEXT_X, 125);
    ctx.font = `200 ${43 * scale}px ${fontFamily}`;
    ctx.fillText(last, TEXT_X + firstWidth + 20 * scale, 125);

    const title = details.title.trim().toUpperCase();
    fitFont(ctx, title, 400, 26, fontFamily, 620);
    ctx.fillText(title, TEXT_X, 180);

    const phone = formatPhone(details.phone);
    fitFont(ctx, phone, 400, 27, fontFamily, 480);
    ctx.fillText(phone, CONTACT_X, 262);

    const email = details.email.trim().toLowerCase();
    fitFont(ctx, email, 400, 27, fontFamily, 440);
    ctx.fillText(email, CONTACT_X, 298);
}
