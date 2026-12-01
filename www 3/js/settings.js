document.addEventListener('DOMContentLoaded', async () => {
    const session = await checkLogin();
    if (!session) return;
    setupLogoutButton();
    let access;
    try {
        access = await run(db.rpc('mcft_my_access'));
    } catch (error) {
        const message = document.getElementById('settings-denied');
        message.hidden = false;
        message.textContent = 'Account management is unavailable. ' + error.message;
        return;
    }
    if (access?.role !== 'administrator') {
        document.getElementById('settings-denied').hidden = false;
        return;
    }

    const controls = document.getElementById('account-controls');
    const form = document.getElementById('invite-form');
    const status = document.getElementById('account-status');
    const rows = document.getElementById('account-rows');
    const previous = document.getElementById('previous-accounts');
    const next = document.getElementById('next-accounts');
    let page = 1;
    let busy = false;
    controls.hidden = false;

    async function request(body) {
        const { data, error } = await db.functions.invoke('mcft-users', { body });
        if (error) {
            const detail = await error.context?.json?.().catch(() => null);
            throw new Error(detail?.error || 'App invitations require the optional Supabase function. You can create the login in Supabase and assign its role in Accounts.');
        }
        return data;
    }

    const filter = document.getElementById('account-filter');
    function filterRows() {
        const value = filter.value.trim().toLowerCase();
        for (const row of rows.rows) row.hidden = value !== '' && !row.cells[0].textContent.toLowerCase().includes(value);
    }
    filter.addEventListener('input',filterRows);

    async function load(targetPage) {
        const [data,scopes] = await Promise.all([
            run(db.rpc('mcft_admin_accounts', { account_page: targetPage })),
            run(db.rpc('mcft_admin_scopes'))
        ]);
        const scopeById = new Map(scopes.map(scope => [scope.user_id,scope]));
        page = targetPage;
        rows.replaceChildren();
        if (!data.accounts.length) {
            const cell = rows.insertRow().insertCell();
            cell.colSpan = 3;
            cell.textContent = 'No accounts on this page.';
        }

        for (const account of data.accounts) {
            const row = rows.insertRow();
            row.insertCell().textContent = account.email;
            const access = row.insertCell();
            const action = row.insertCell();
            const reset = document.createElement('button');
            reset.type = 'button';
            reset.className = 'table-btn';
            reset.textContent = 'Send password reset';
            reset.onclick = () => perform(async () => {
                await run(db.auth.resetPasswordForEmail(account.email, {
                    redirectTo: new URL('password.html',location.href).href
                }));
                status.textContent = 'Password reset requested. If email is configured, the account will receive a link.';
            });
            action.append(reset);
            if (['administrator','manager'].includes(account.role)) {
                const scope = scopeById.get(account.id);
                const departments = document.createElement('input');
                departments.value = scope?.departments?.join(', ') || '';
                departments.placeholder = 'Departments, comma separated';
                departments.setAttribute('aria-label','Departments for ' + account.email);
                const organization = document.createElement('input');
                organization.type = 'checkbox';
                organization.checked = Boolean(scope?.workforce_wide);
                const label = document.createElement('label');
                label.append(organization,' Organization-wide workforce access');
                const button = document.createElement('button');
                button.className = 'table-btn';
                button.type = 'button';
                button.textContent = 'Save workforce scope';
                button.onclick = () => perform(async () => {
                    if (organization.checked && !confirm('Grant this account workforce access across all departments?')) return;
                    await run(db.rpc('mcft_admin_scope',{
                        account_id: account.id, departments: departments.value.split(',').map(value=>value.trim()).filter(Boolean),
                        workforce_wide: organization.checked
                    }));
                    await load(page);
                    status.textContent = 'Workforce scope saved.';
                });
                const block = document.createElement('div');
                block.className = 'account-form';
                block.append(departments,label,button);
                action.append(block);
            }
            if (account.administrator) {
                access.textContent = 'Administrator';
                continue;
            }
            const select = document.createElement('select');
            select.setAttribute('aria-label', 'Access for ' + account.email);
            select.append(new Option('Employee', 'employee'), new Option('Manager', 'manager'), new Option('No access', 'disabled'));
            select.value = ['employee', 'manager'].includes(account.role) ? account.role : 'disabled';
            const employee = document.createElement('input');
            employee.placeholder = 'Employee number';
            employee.setAttribute('aria-label', 'Employee number for ' + account.email);
            employee.value = account.employeeNo;
            employee.hidden = select.value !== 'employee';
            select.onchange = () => { employee.hidden = select.value !== 'employee'; };
            access.append(select, employee);
            const save = document.createElement('button');
            save.type = 'button';
            save.className = 'table-btn';
            save.textContent = 'Save';
            save.onclick = () => perform(async () => {
                if (select.value === 'disabled' && account.role !== 'disabled' && !confirm('Remove access for this account?')) return;
                await run(db.rpc('mcft_admin_assign', {
                    account_id: account.id, assigned_role: select.value, employee_number: employee.value
                }));
                await load(page);
                status.textContent = 'Access saved.';
            });
            action.append(save);
        }

        filterRows();
        previous.disabled = page === 1;
        next.disabled = !data.hasNext;
    }

    async function perform(action) {
        if (busy) return;
        busy = true;
        status.textContent = 'Working…';
        try {
            await action();
            if (status.textContent === 'Working…') status.textContent = '';
        } catch (error) {
            status.textContent = error.message;
        } finally {
            busy = false;
        }
    }

    const inviteRole = form.elements.role;
    const inviteEmployee = form.elements.employeeNo;
    function toggleEmployeeField() {
        const required = inviteRole.value === 'employee';
        inviteEmployee.closest('label').hidden = !required;
        inviteEmployee.required = required;
    }
    inviteRole.addEventListener('change', toggleEmployeeField);
    toggleEmployeeField();

    form.addEventListener('submit', event => {
        event.preventDefault();
        perform(async () => {
            const values = new FormData(form);
            const result = await request({ action: 'invite', email: values.get('email'), role: values.get('role'), employeeNo: values.get('employeeNo') });
            form.reset();
            toggleEmployeeField();
            await load(1);
            status.textContent = result.message;
        });
    });
    previous.onclick = () => perform(() => load(page - 1));
    next.onclick = () => perform(() => load(page + 1));
    await perform(() => load(1));
});
