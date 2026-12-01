document.addEventListener('DOMContentLoaded', async () => {
    if (!await checkLogin()) return;
    setupLogoutButton();
    const form = document.getElementById('catalog-form');
    const message = document.getElementById('catalog-status');
    async function load() {
        const records = await run(db.from('mcft_catalog').select('*').order('kind').order('value'));
        const rows = document.getElementById('catalog-rows');
        rows.replaceChildren();
        form.elements.parent_value.replaceChildren(new Option('Choose department', ''));
        for (const record of records) {
            const row = rows.insertRow();
            for (const key of ['kind', 'value', 'label']) row.insertCell().textContent = record[key];
            if (record.kind === 'department') form.elements.parent_value.add(new Option(record.label, record.value));
        }
        message.textContent = records.length ? '' : 'No reference values yet.';
    }
    function updateDepartment() {
        const required = form.elements.kind.value === 'position';
        form.elements.parent_value.required = required;
        form.elements.parent_value.parentElement.hidden = !required;
    }
    try {
        const access = await run(db.rpc('mcft_my_access'));
        if (access?.role !== 'administrator') {
            message.textContent = 'Administrator access is required.';
            return;
        }
        await load();
        form.hidden = false;
        updateDepartment();
    } catch (error) {
        message.textContent = 'Reference values are unavailable. ' + error.message;
        return;
    }
    form.elements.kind.addEventListener('change', updateDepartment);
    form.addEventListener('submit', async event => {
        event.preventDefault();
        const button = form.querySelector('button');
        button.disabled = true;
        try {
            await run(db.from('mcft_catalog').upsert({
                kind: form.elements.kind.value,
                value: form.elements.value.value.trim(),
                label: form.elements.label.value.trim(),
                parent_value: form.elements.kind.value === 'position' ? form.elements.parent_value.value : null
            }));
            await load();
            message.textContent = 'Reference value saved.';
        } catch (error) {
            message.textContent = error.message;
        } finally {
            button.disabled = false;
        }
    });
});
