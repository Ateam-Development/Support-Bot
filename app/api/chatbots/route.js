import { NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth-middleware';
import { getChatbotsByUserId, createChatbot } from '@/lib/db';
import { handleApiError } from '@/lib/api-utils';
import { getOwnedOrganization } from '@/lib/organizations';

/**
 * GET /api/chatbots
 * List all chatbots for authenticated user
 */
export async function GET(request) {
    try {
        // Verify authentication
        const authResult = await verifyAuth(request);
        if (authResult.error) {
            return authResult.error;
        }

        const { user } = authResult;
        const chatbots = await getChatbotsByUserId(user.uid);

        return NextResponse.json({
            success: true,
            data: chatbots
        });
    } catch (error) {
        return handleApiError(error, 'fetching chatbots');
    }
}

/**
 * POST /api/chatbots
 * Create a new chatbot
 */
export async function POST(request) {
    try {
        // Verify authentication
        const authResult = await verifyAuth(request);
        if (authResult.error) {
            return authResult.error;
        }

        const { user } = authResult;
        const { name, primaryColor, welcomeMessage, model, organizationId } = await request.json();

        // Chatbots live inside an organization whose mailbox sends all their emails
        const org = await getOwnedOrganization(organizationId, user.uid);
        if (!org) {
            return NextResponse.json(
                { success: false, error: 'BadRequest', message: 'Create an organization first' },
                { status: 400 }
            );
        }
        if (!org.mail?.passwordEnc) {
            return NextResponse.json(
                { success: false, error: 'EmailNotConfigured', message: `Set up the email for "${org.name}" before creating chatbots` },
                { status: 400 }
            );
        }

        const chatbot = await createChatbot(user.uid, {
            name,
            primaryColor,
            welcomeMessage,
            model,
            organizationId: org.id
        });

        return NextResponse.json(
            {
                success: true,
                data: chatbot
            },
            { status: 201 }
        );
    } catch (error) {
        return handleApiError(error, 'creating chatbot');
    }
}
