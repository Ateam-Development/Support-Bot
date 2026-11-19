import { NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth-middleware';
import { handleApiError } from '@/lib/api-utils';
import { getFirestore } from '@/lib/firebase-admin';
import { getOwnedOrganization, updateOrganization, publicOrganization } from '@/lib/organizations';

const notFound = () => NextResponse.json({ success: false, error: 'NotFound', message: 'Organization not found' }, { status: 404 });

/**
 * PATCH /api/organizations/:orgId
 * Body: { name?, email?, appPassword?, fromName? }. A new email or password is verified with Gmail first.
 */
export async function PATCH(request, { params }) {
    try {
        const authResult = await verifyAuth(request);
        if (authResult.error) return authResult.error;

        const { orgId } = await params;
        if (!(await getOwnedOrganization(orgId, authResult.user.uid))) return notFound();

        const org = await updateOrganization(orgId, await request.json());
        return NextResponse.json({ success: true, data: publicOrganization(org) });
    } catch (error) {
        if (error.status === 400) {
            return NextResponse.json({ success: false, error: 'BadRequest', message: error.message }, { status: 400 });
        }
        return handleApiError(error, 'updating organization');
    }
}

/**
 * DELETE /api/organizations/:orgId
 * Only allowed when the organization has no chatbots.
 */
export async function DELETE(request, { params }) {
    try {
        const authResult = await verifyAuth(request);
        if (authResult.error) return authResult.error;

        const { orgId } = await params;
        if (!(await getOwnedOrganization(orgId, authResult.user.uid))) return notFound();

        const firestore = getFirestore();
        const bots = await firestore.collection('chatbots').where('organizationId', '==', orgId).limit(1).get();
        if (!bots.empty) {
            return NextResponse.json(
                { success: false, error: 'Conflict', message: 'Delete or move this organization\'s chatbots first' },
                { status: 409 }
            );
        }

        await firestore.collection('organizations').doc(orgId).delete();
        return NextResponse.json({ success: true });
    } catch (error) {
        return handleApiError(error, 'deleting organization');
    }
}
