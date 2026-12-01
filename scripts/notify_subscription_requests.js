require('dotenv').config();
const nodemailer = require('nodemailer');
const supabase = require('../lib/supabase');

async function notify() {
    const { data: requests, error } = await supabase.rpc('claim_newsletter_requests');
    if (error) throw new Error('Could not claim subscription requests');
    if (!requests.length) return;
    const transport = nodemailer.createTransport({
        service: 'gmail',
        auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS }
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
                subject: '[Newsletter request] New subscription request',
                messageId: '<newsletter-request-' + request.id + '@notifications.local>',
                text: 'Subscription request\n\nEmail: ' + request.email +
                    '\nRequested at (KST): ' + timestamp
            });
            const { error: updateError } = await supabase.from('newsletter_requests')
                .update({ notified_at: new Date().toISOString(), claimed_at: null, claim_token: null })
                .eq('id', request.id).eq('claim_token', request.claim_token);
            if (updateError) throw new Error('Could not acknowledge delivery');
        } catch {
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
