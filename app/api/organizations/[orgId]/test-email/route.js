import { NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/auth-middleware';
import { getOwnedOrganization, sendOrgEmail } from '@/lib/organizations';
import { escapeHtml } from '@/lib/notify';

/**
 * POST /api/organizations/:orgId/test-email
 * Sends a test email from the organization's mailbox to itself.
 */
export async function POST(request, { params }) {
    try {
        const authResult = await verifyAuth(request);
        if (authResult.error) return authResult.error;

        const { orgId } = await params;
        const org = await getOwnedOrganization(orgId, authResult.user.uid);
        if (!org) {
            return NextResponse.json({ success: false, error: 'NotFound', message: 'Organization not found' }, { status: 404 });
        }
        if (!org.mail?.passwordEnc) {
            return NextResponse.json({ success: false, error: 'BadRequest', message: 'Set up the organization email first' }, { status: 400 });
        }

        await sendOrgEmail(org, [org.mail.email], `Test email from ${org.name}`, `
            <div style="font-family: sans-serif; padding: 20px; color: #333; max-width: 600px;">
                <h2 style="color: #2563eb;">Email is working</h2>
                <p>Lead alerts, live chat notifications and booking invites for <strong>${escapeHtml(org.name)}</strong> will be sent from this address.</p>
            </div>
        `);
        return NextResponse.json({ success: true, data: { sentTo: org.mail.email } });
    } catch (error) {
        console.error('[ORG-MAIL] Test email failed:', error);
        return NextResponse.json({ success: false, error: 'SendFailed', message: `Sending failed: ${error.message}` }, { status: 502 });
    }
}
