require('dotenv').config();
const nodemailer = require('nodemailer');
const supabase = require('../lib/supabase');

async function checkConnection() {
    const publicKey = process.env.SUPABASE_ANON_KEY;
    if (!publicKey) throw new Error('Public connection key missing');
    const endpoint = process.env.SUPABASE_URL + '/functions/v1/newsletter-request';
    const headers = { 'Content-Type': 'application/json', apikey: publicKey,
        Authorization: 'Bearer ' + publicKey, Origin: 'https://taketezy.github.io' };
    const invalid = await fetch(endpoint, { method: 'POST', headers,
        body: JSON.stringify({ email: 'invalid', consent: true }), signal: AbortSignal.timeout(20000) });
    if (invalid.status !== 400) throw new Error('Invalid submissions were not rejected');
    const response = await fetch(endpoint, { method: 'POST', headers,
        body: JSON.stringify({ email: 'newsletter-connection-test@example.com', consent: true }),
        signal: AbortSignal.timeout(20000) });
    if (!response.ok || (await response.json()).ok !== true) throw new Error('Request endpoint check failed');
    console.log('Public request endpoint verified');
}

async function notify() {
    if (process.env.CHECK_SUBSCRIPTION_CONNECTION === 'true') await checkConnection();
    const { data: requests, error } = await supabase.rpc('claim_newsletter_requests');
    if (error) throw new Error('Could not claim subscription requests');
    if (!requests.length) return;
    const transport = nodemailer.createTransport({
        service: 'gmail',
        auth: { user: process.env.EMAIL_USER.trim(), pass: process.env.EMAIL_PASS.replace(/\s+/g, '') }
    });
    let failed = false;
    for (const request of requests) {
        try {
            const timestamp = new Intl.DateTimeFormat('en-GB', {
                timeZone: 'Asia/Seoul', dateStyle: 'medium', timeStyle: 'long'
            }).format(new Date(request.created_at));
            await transport.sendMail({
                from: process.env.EMAIL_USER,
                to: process.env.EMAIL_USER,
                subject: (request.email === 'newsletter-connection-test@example.com' ? '[TEST] ' : '') + '[Newsletter request] New subscription request',
                messageId: '<newsletter-request-' + request.id + '@notifications.local>',
                text: 'Subscription request\n\nEmail: ' + request.email +
                    '\nRequested at (KST): ' + timestamp
            });
            const { error: updateError } = await supabase.from('newsletter_requests')
                .update({ notified_at: new Date().toISOString(), claimed_at: null, claim_token: null })
                .eq('id', request.id).eq('claim_token', request.claim_token);
            if (updateError) throw new Error('Could not acknowledge delivery');
        } catch (error) {
            console.error('Notification delivery failed', error.code || 'ACK_FAILED', error.responseCode || '');
            failed = true;
            // Leave the claim in place. A later run retries after the lease expires.
        }
    }
    console.log('Subscription notification processing finished');
    if (failed) throw new Error('Some notifications will be retried');
}

notify().catch(() => {
    console.error('Subscription notification processing failed');
    process.exitCode = 1;
});
