const recoveryForm = document.getElementById('recovery-form');
const passwordForm = document.getElementById('password-form');
const message = document.getElementById('password-status');
const invite = callbackParameters.get('type') === 'invite' && callbackParameters.has('access_token');

db.auth.onAuthStateChange((event, session) => {
    if (session && (event === 'PASSWORD_RECOVERY' || (invite && event === 'SIGNED_IN'))) {
        recoveryForm.hidden = true;
        passwordForm.hidden = false;
        message.textContent = '';
    }
});

if (callbackParameters.has('error')) {
    history.replaceState(null, '', location.pathname);
    message.textContent = 'This link is invalid or expired. Request a new password link.';
}

recoveryForm.addEventListener('submit', async event => {
    event.preventDefault();
    const button = recoveryForm.querySelector('button');
    button.disabled = true;
    try {
        const { error } = await db.auth.resetPasswordForEmail(
            document.getElementById('recovery-email').value.trim(),
            { redirectTo: new URL('password.html', location.href).href }
        );
        if (error) throw error;
        message.textContent = 'If this email can receive a reset link, check its inbox.';
    } catch {
        message.textContent = 'Could not request a reset link. Try again later.';
    } finally {
        button.disabled = false;
    }
});

passwordForm.addEventListener('submit', async event => {
    event.preventDefault();
    const password = document.getElementById('new-password').value;
    if (password !== document.getElementById('confirm-password').value) {
        message.textContent = 'Passwords must match.';
        return;
    }

    const button = passwordForm.querySelector('button');
    button.disabled = true;
    let saved = false;
    try {
        const { error } = await db.auth.updateUser({ password });
        if (error) throw error;
        saved = true;
        const result = await db.auth.signOut({ scope: 'global' });
        if (result.error) throw result.error;
        location.replace('login.html?password=updated');
    } catch (error) {
        message.textContent = saved ? 'Password saved. Sign out from the dashboard and sign in again.' : error.message;
        button.disabled = false;
    }
});
