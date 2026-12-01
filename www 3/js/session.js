async function checkLogin() {
    const { data, error } = await db.auth.getSession();
    if (error || !data.session) {
        location.replace('login.html');
        return null;
    }
    const name = document.getElementById('user-name');
    if (name) name.textContent = data.session.user.email;
    const role = document.getElementById('user-role');
    if (role) {
        role.textContent = 'Signed in';
        db.rpc('mcft_my_access').then(({ data: access }) => {
            if (access?.role) role.textContent = access.role[0].toUpperCase() + access.role.slice(1);
        }).catch(() => {});
    }
    return data.session;
}

function setupLogoutButton() {
    document.getElementById('logout-button')?.addEventListener('click', async () => {
        const { error } = await db.auth.signOut();
        if (error) {
            alert(error.message);
            return;
        }
        location.replace('login.html');
    });
}
