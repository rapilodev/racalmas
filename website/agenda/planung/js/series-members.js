if (window.namespace_series_members_js) throw "stop"; window.namespace_series_members_js = true;
"use strict";

// Redaktion einer Sendereihe (series-members.cgi)

// Mitglieder der Sendereihe: Dialog mit Zuordnungsliste (forms.js), gleiches Verfahren wie Rollen und Studios.
// Zugewiesene sind vorausgewählt; ohne Recht zum Hinzufügen/Entfernen sind die betroffenen Einträge gesperrt.
async function editSeriesMembers(btn) {
    const ids = { project_id: btn.dataset.project_id, studio_id: btn.dataset.studio_id, series_id: btn.dataset.series_id };
    const data = await getJson('series-members.cgi', { action: 'list_members', ...ids });
    if (!data) return;
    const members = data.users.filter(u => u.member).map(u => u.id);
    const items = data.users.map(u => ({
        id: u.id,
        label: u.full_name || u.name,
        note: [u.full_name ? u.name : '', u.in_studio ? '' : tr('label_member_no_rights')].filter(Boolean).join(' · '),
        locked: u.member ? !data.can.remove : !data.can.add,
        title: tr(u.member ? 'hint_member_remove_locked' : 'hint_member_add_locked'),
    }));
    const ui = showFormDialog({
        title: escapeHtml(tr('button_edit_member')), width: 'min(38rem, 94vw)',
        content: checkListHtml(items, members, { name: 'user', hint: tr('hint_members'), empty: tr('label_no_members') }),
        buttons: { [tr('button_save')]: () => ui.submit(), [tr('button_cancel')]: closeDialog },
    }, async form => {
        const wanted = checkListValue(form, 'user');
        closeDialog();
        if (sameIds(wanted, members)) return;
        if (!await postJson('series-members.cgi', { action: 'set_members', ...ids, user_ids: wanted.join(',') })) return;
        showInfo(tr('label_saved'));
        loadUrl('series-members.cgi?' + new URLSearchParams(ids).toString());
    });
}

// init function
window.calcms ??= {};
window.calcms.init_series_members = async function(el) {
    await loadLocalization('series');
    document.getElementById('edit_members')?.addEventListener('click', e => editSeriesMembers(e.currentTarget));
    formatDates(document.getElementById('content'));
};
