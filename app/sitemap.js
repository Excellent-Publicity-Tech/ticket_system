export default async function sitemap() {
    const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://it.mechanicsetu.tech').replace(/\/$/, '');

    const staticUrls = [
        {
            url: `${baseUrl}/`,
            lastModified: new Date(),
            changeFrequency: 'daily',
            priority: 1,
            images: [`${baseUrl}/favicon.png`, `${baseUrl}/logo_my.png`],
        },
        {
            url: `${baseUrl}/terms`,
            lastModified: new Date(),
            changeFrequency: 'monthly',
            priority: 0.3,
        },
        {
            url: `${baseUrl}/policies`,
            lastModified: new Date(),
            changeFrequency: 'monthly',
            priority: 0.3,
        },
    ];

    return staticUrls;
}
