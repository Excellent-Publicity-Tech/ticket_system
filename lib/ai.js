import { GoogleGenerativeAI } from '@google/generative-ai';

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || '');

/**
 * Analyze ticket description using AI to suggest priority and category
 * @param {string} title - Ticket title
 * @param {string} description - Ticket description
 * @returns {Promise<{priority: string, category: string, tags: string[]}>}
 */
export async function triageTicket(title, description) {
    if (!process.env.GEMINI_API_KEY) {
        console.warn('GEMINI_API_KEY not set, skipping AI triage');
        return { priority: null, category: null, tags: [] };
    }

    try {
        const model = genAI.getGenerativeModel({ model: 'gemini-flash-latest' });

        const prompt = `You are a technical support triage assistant. Analyze this support ticket and provide:
1. Priority level (LOW, MEDIUM, or HIGH)
2. Category (Hardware, Software, Network, Access & Security, or Other)
3. Up to 3 relevant tags from this list: urgent, battery, screen, keyboard, mouse, wifi, slow-performance, driver-issue, virus-malware, printer, email, vpn, computer, laptop, power-issue, boot-issue, system-crash

Ticket Title: ${title}
Ticket Description: ${description}

Respond ONLY with valid JSON in this exact format:
{
  "priority": "MEDIUM",
  "category": "Hardware",
  "tags": ["battery", "urgent"]
}`;

        const result = await model.generateContent(prompt);
        const response = await result.response;
        const text = response.text();

        // Extract JSON from response (handle markdown code blocks)
        const jsonMatch = text.match(/\{[\s\S]*\}/);
        if (!jsonMatch) {
            console.error('AI response did not contain valid JSON:', text);
            return { priority: null, category: null, tags: [] };
        }

        const parsed = JSON.parse(jsonMatch[0]);
        return {
            priority: parsed.priority || null,
            category: parsed.category || null,
            tags: Array.isArray(parsed.tags) ? parsed.tags : [],
        };
    } catch (error) {
        console.error('AI triage failed:', error);
        return { priority: null, category: null, tags: [] };
    }
}
/**
 * Find similar resolved tickets based on description
 * @param {string} description - Ticket description to match
 * @param {number} limit - Number of similar tickets to return
 * @param {string|null} excludeTicketId - ID of the ticket to exclude from results
 * @returns {Promise<Array>}
 */
export async function findSimilarTickets(description, limit = 5, excludeTicketId = null) {
    const { prisma } = await import('./prisma');

    // Simple keyword-based matching for now
    // In production, you'd use embeddings or full-text search
    const keywords = description
        .toLowerCase()
        .split(/\s+/)
        .filter(word => word.length > 3) // Filter out short words
        .slice(0, 10); // Limit to first 10 keywords

    if (keywords.length === 0) {
        return [];
    }

    try {
        // Find resolved tickets with similar keywords
        const tickets = await prisma.ticket.findMany({
            where: {
                status: 'RESOLVED',
                ...(excludeTicketId ? { id: { not: excludeTicketId } } : {}),
                OR: keywords.map(keyword => ({
                    OR: [
                        { title: { contains: keyword, mode: 'insensitive' } },
                        { description: { contains: keyword, mode: 'insensitive' } },
                    ],
                })),
            },
            include: {
                category: true,
                tags: {
                    include: {
                        tag: true,
                    },
                },
                comments: {
                    orderBy: { createdAt: 'desc' },
                    take: 1,
                },
            },
            orderBy: {
                resolvedAt: 'desc',
            },
            take: limit,
        });

        return tickets;
    } catch (error) {
        console.error('Failed to find similar tickets:', error);
        return [];
    }
}
