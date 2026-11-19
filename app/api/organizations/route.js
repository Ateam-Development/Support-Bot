import { NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth-middleware';
import { handleApiError } from '@/lib/api-utils';
import { getChatbotsByUserId } from '@/lib/db';
import { createOrganization, ensureOrganizationsForUser, publicOrganization } from '@/lib/organizations';

/**
 * GET /api/organizations
 * The user's organizations. Bots from before organizations existed are moved into a default one.
 */
export async function GET(request) {
    try {
        const authResult = await verifyAuth(request);
        if (authResult.error) return authResult.error;

        const { uid } = authResult.user;
        const chatbots = await getChatbotsByUserId(uid);
        const orgs = await ensureOrganizationsForUser(uid, chatbots);

        return NextResponse.json({
            success: true,
            data: orgs.map(org => ({
                ...publicOrganization(org),
                chatbotCount: chatbots.filter(b => b.organizationId === org.id).length
            }))
        });
    } catch (error) {
        return handleApiError(error, 'fetching organizations');
    }
}

/**
 * POST /api/organizations
 * Body: { name, email, appPassword, fromName? }. The Gmail login is verified before saving.
 */
export async function POST(request) {
    try {
        const authResult = await verifyAuth(request);
        if (authResult.error) return authResult.error;

        const org = await createOrganization(authResult.user.uid, await request.json());
        return NextResponse.json({ success: true, data: { ...publicOrganization(org), chatbotCount: 0 } }, { status: 201 });
    } catch (error) {
        if (error.status === 400) {
            return NextResponse.json({ success: false, error: 'BadRequest', message: error.message }, { status: 400 });
        }
        return handleApiError(error, 'creating organization');
    }
}
