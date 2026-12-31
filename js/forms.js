(function () {
  if (!requireLogin()) return;
  initAppNav('forms');

  const user = Auth.getUser();
  const avatarEl = document.getElementById('avatarInitial');
  if (user && avatarEl) avatarEl.textContent = user.name.charAt(0).toUpperCase();

  const wrap = document.getElementById('formsWrap');
  const websiteFilter = document.getElementById('websiteFilter');
  const refreshBtn = document.getElementById('refreshFormsBtn');
  const formsCountEl = document.getElementById('formsCount');
  const modal = document.getElementById('formModal');
  const modalTitle = document.getElementById('modalTitle');
  const modalError = document.getElementById('modalError');
  const formEl = document.getElementById('formForm');
  const formIdInput = document.getElementById('formId');
  const formWebsiteSelect = document.getElementById('formWebsite');
  const formNameInput = document.getElementById('formName');
  const fieldRows = document.getElementById('fieldRows');
  const saveBtn = document.getElementById('saveFormBtn');

  const snippetModal = document.getElementById('snippetModal');

  const params = new URLSearchParams(window.location.search);
  const initialWebsiteId = params.get('websiteId') || '';

  let websites = [];
  let forms = [];
  let formsById = {};
  let fieldRowCount = 0;
  let filterInitialized = false;
  let loadSequence = 0;
  let dashboardFormCount = null;
  const FIELD_TYPES = ['text', 'email', 'tel', 'number', 'date', 'time', 'textarea', 'select', 'checkbox'];

  function normalizeFormFields(fields) {
    if (Array.isArray(fields)) return fields.filter(Boolean);
    if (fields && typeof fields === 'object') return Object.values(fields).filter(Boolean);
    return [];
  }

  function normalizeForm(raw) {
    const safe = raw && typeof raw === 'object' ? raw : {};
    return {
      ...safe,
      id: safe.id !== undefined && safe.id !== null ? String(safe.id) : '',
      name: typeof safe.name === 'string' && safe.name.trim() ? safe.name : 'Untitled form',
      websiteId: typeof safe.websiteId === 'string' ? safe.websiteId : '',
      enabled: safe.enabled !== false,
      createdAt: Number(safe.createdAt) || 0,
      fields: normalizeFormFields(safe.fields)
    };
  }

  function deduplicateAndSortForms(list) {
    const byId = new Map();
    const unkeyed = [];
    (Array.isArray(list) ? list : []).forEach((item) => {
      const normalized = normalizeForm(item);
      if (normalized.id) {
        byId.set(normalized.id, normalized);
      } else {
        unkeyed.push(normalized);
      }
    });
    return [...byId.values(), ...unkeyed].sort((a, b) => b.createdAt - a.createdAt);
  }

  function safeAttr(value) {
    if (typeof escapeAttr === 'function') return escapeAttr(value);
    return String(value === undefined || value === null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function syncUrlFilter(websiteId) {
    try {
      const nextUrl = new URL(window.location.href);
      if (websiteId) nextUrl.searchParams.set('websiteId', websiteId);
      else nextUrl.searchParams.delete('websiteId');
      window.history.replaceState({}, '', nextUrl.toString());
    } catch {
      // ignore if history API is unavailable
    }
  }

  function fieldRowHtml(field) {
    const rowId = `fr${++fieldRowCount}`;
    const f = field || { name: '', label: '', type: 'text', required: false };
    return `
      <div class="field-row" data-row-id="${rowId}">
        <input type="text" placeholder="field_name" class="fr-name" value="${safeAttr(f.name)}">
        <input type="text" placeholder="Label" class="fr-label" value="${safeAttr(f.label)}">
        <select class="fr-type">
          ${FIELD_TYPES.map((t) => `<option value="${t}" ${t === f.type ? 'selected' : ''}>${t}</option>`).join('')}
        </select>
        <label class="checkbox-row" style="font-size:12px;"><input type="checkbox" class="fr-required" ${f.required ? 'checked' : ''}> Req.</label>
        <button type="button" class="remove-field" title="Remove field">&times;</button>
      </div>`;
  }

  function addFieldRow(field) {
    const div = document.createElement('div');
    div.innerHTML = fieldRowHtml(field);
    const row = div.firstElementChild;
    row.querySelector('.remove-field').addEventListener('click', () => row.remove());
    fieldRows.appendChild(row);
  }

  document.getElementById('addFieldBtn').addEventListener('click', () => addFieldRow());

  function collectFields() {
    return Array.from(fieldRows.querySelectorAll('.field-row')).map((row) => ({
      name: row.querySelector('.fr-name').value.trim(),
      label: row.querySelector('.fr-label').value.trim(),
      type: row.querySelector('.fr-type').value,
      required: row.querySelector('.fr-required').checked
    }));
  }

  function openModal(mode, formData) {
    modalError.classList.remove('is-visible');
    fieldRows.innerHTML = '';
    formIdInput.value = '';
    formNameInput.value = '';

    formWebsiteSelect.innerHTML = websites
      .map((w) => `<option value="${safeAttr(w.id)}">${escapeHtml(w.name)}</option>`)
      .join('');

    if (mode === 'edit' && formData) {
      modalTitle.textContent = 'Edit form';
      formIdInput.value = formData.id;
      formWebsiteSelect.value = formData.websiteId;
      formWebsiteSelect.disabled = true;
      formNameInput.value = formData.name;
      const fields = normalizeFormFields(formData.fields);
      if (fields.length) {
        fields.forEach((f) => addFieldRow(f));
      } else {
        addFieldRow({ name: 'name', label: 'Name', type: 'text', required: true });
      }
    } else {
      modalTitle.textContent = 'Add form';
      formWebsiteSelect.disabled = false;
      const targetWebsiteId = websiteFilter.value || initialWebsiteId;
      if (targetWebsiteId && websites.some((w) => w.id === targetWebsiteId)) {
        formWebsiteSelect.value = targetWebsiteId;
      }
      addFieldRow({ name: 'name', label: 'Name', type: 'text', required: true });
      addFieldRow({ name: 'email', label: 'Email', type: 'email', required: true });
      addFieldRow({ name: 'message', label: 'Message', type: 'textarea', required: false });
    }
    modal.classList.add('is-open');
  }

  function closeModal() { modal.classList.remove('is-open'); }

  document.getElementById('openCreateBtn').addEventListener('click', () => {
    if (websites.length === 0) {
      showToast('Add a website first', 'error');
      return;
    }
    openModal('create');
  });
  document.getElementById('closeModalBtn').addEventListener('click', closeModal);
  document.getElementById('cancelModalBtn').addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });

  function renderFormRow(f, websiteNames) {
    try {
      const isEnabled = f.enabled !== false;
      const fieldCount = Array.isArray(f.fields) ? f.fields.length : 0;
      const websiteLabel = websiteNames[f.websiteId] || 'Unknown site';
      const createdText = timeAgo(f.createdAt);
      const idAttr = safeAttr(f.id);
      return `
        <div class="list-row" data-form-id="${idAttr}">
          <div class="list-row-main">
            <h3>${escapeHtml(f.name)} ${isEnabled ? '<span class="badge badge-success">Enabled</span>' : '<span class="badge badge-muted">Disabled</span>'}</h3>
            <div class="meta">${escapeHtml(websiteLabel)} · ${fieldCount} field${fieldCount === 1 ? '' : 's'} · created ${escapeHtml(createdText)}</div>
          </div>
          <div class="list-row-actions">
            <button class="btn btn-secondary btn-sm" data-action="snippet" data-id="${idAttr}">Get snippet</button>
            <a class="btn btn-ghost btn-sm" href="submissions.html?formId=${encodeURIComponent(f.id)}">Submissions</a>
            <button class="btn btn-ghost btn-sm" data-action="edit" data-id="${idAttr}">Edit</button>
            <button class="btn btn-ghost btn-sm" data-action="toggle" data-id="${idAttr}">${isEnabled ? 'Disable' : 'Enable'}</button>
            <button class="btn btn-danger btn-sm" data-action="delete" data-id="${idAttr}">Delete</button>
          </div>
        </div>
      `;
    } catch (err) {
      console.error('Failed to render form row:', f, err);
      return `
        <div class="list-row">
          <div class="list-row-main">
            <h3>${escapeHtml((f && f.name) || 'Form')} <span class="badge badge-danger">Display error</span></h3>
            <div class="meta">This form could not be fully displayed. Try refreshing the page.</div>
          </div>
        </div>
      `;
    }
  }

  function renderForms() {
    formsById = Object.fromEntries(forms.filter((f) => f.id).map((form) => [form.id, form]));

    const websiteNames = Object.fromEntries(websites.map((w) => [w.id, w.name]));
    const activeFilter = websiteFilter.value;
    const filtered = activeFilter ? forms.filter((f) => f.websiteId === activeFilter) : forms;

    if (formsCountEl) {
      if (websites.length === 0) {
        formsCountEl.textContent = '';
      } else if (activeFilter) {
        const siteName = websiteNames[activeFilter] || 'selected website';
        formsCountEl.textContent = `Showing ${filtered.length} of ${forms.length} form${forms.length === 1 ? '' : 's'} for ${siteName}`;
      } else {
        formsCountEl.textContent = `Showing ${forms.length} of ${forms.length} form${forms.length === 1 ? '' : 's'}`;
      }
    }

    if (websites.length === 0) {
      wrap.innerHTML = `
        <div class="empty-state">
          <div class="icon">▤</div>
          <h3>Add a website first</h3>
          <p>Forms belong to a website — add one before creating your first form.</p>
          <a class="btn btn-primary" href="websites.html">+ Add website</a>
        </div>`;
      return;
    }

    const mismatchBanner = (typeof dashboardFormCount === 'number' && dashboardFormCount > forms.length)
      ? `<div class="list-row" style="background:var(--color-warning-bg); border-bottom:1px solid #f0d2a6;">
          <div class="list-row-main">
            <div class="meta" style="color:var(--color-warning);">
              <strong>Sync mismatch detected:</strong> Dashboard reports ${dashboardFormCount} form${dashboardFormCount === 1 ? '' : 's'}, but only ${forms.length} loaded here. Click Refresh to retry.
            </div>
          </div>
          <div class="list-row-actions">
            <button type="button" class="btn btn-secondary btn-sm" data-action="refresh">Refresh</button>
          </div>
        </div>`
      : '';

    if (filtered.length === 0) {
      if (activeFilter) {
        const selectedSiteName = websiteNames[activeFilter] || 'this website';
        wrap.innerHTML = mismatchBanner + `
          <div class="empty-state">
            <div class="icon">▤</div>
            <h3>No forms for ${escapeHtml(selectedSiteName)}</h3>
            <p>There are no forms for this website${forms.length ? ` (${forms.length} total across other websites)` : ''}. You can create one or view all forms across all websites.</p>
            <div style="margin-top:12px; display:flex; gap:8px; justify-content:center;">
              <button class="btn btn-primary" data-action="open-create">+ Add form</button>
              <button class="btn btn-secondary" data-action="clear-filter">Show all forms</button>
            </div>
          </div>`;
      } else {
        wrap.innerHTML = mismatchBanner + `
          <div class="empty-state">
            <div class="icon">▤</div>
            <h3>No forms yet</h3>
            <p>Create a form to get its integration snippet.</p>
            <button class="btn btn-primary" data-action="open-create">+ Add form</button>
          </div>`;
      }
      return;
    }

    const filterBanner = activeFilter && forms.length > filtered.length
      ? `<div class="list-row" style="background:#fafaff;">
          <div class="list-row-main"><div class="meta">Showing ${filtered.length} of ${forms.length} forms (filtered by ${escapeHtml(websiteNames[activeFilter] || 'website')})</div></div>
          <div class="list-row-actions"><button class="btn btn-ghost btn-sm" data-action="clear-filter">Show all forms</button></div>
        </div>`
      : '';

    wrap.innerHTML = mismatchBanner + filterBanner + filtered.map((f) => renderFormRow(f, websiteNames)).join('');
  }

  async function saveForm() {
    modalError.classList.remove('is-visible');
    const name = formNameInput.value.trim();
    const websiteId = formWebsiteSelect.value;
    const fields = collectFields();

    if (!name) return showFormError('Please name your form.');
    if (!websiteId) return showFormError('Please choose a website.');
    if (fields.length === 0) return showFormError('Add at least one field.');
    for (const f of fields) {
      if (!f.name || !/^[a-zA-Z][a-zA-Z0-9_]*$/.test(f.name)) {
        return showFormError(`Field name "${f.name}" is invalid. Use letters, numbers, and underscores, starting with a letter.`);
      }
      if (!f.label) return showFormError('Every field needs a label.');
    }

    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving...';
    try {
      if (formIdInput.value) {
        const { form: updated } = await Api.updateForm(formIdInput.value, { name, fields });
        if (updated) {
          forms = deduplicateAndSortForms(forms.map((f) => (f.id === updated.id ? updated : f)));
          renderForms();
        }
        showToast('Form updated', 'success');
        closeModal();
        await loadForms();
      } else {
        const { form: created } = await Api.createForm({ websiteId, name, fields });
        const websiteNames = Object.fromEntries(websites.map((w) => [w.id, w.name]));
        const createdName = websiteNames[websiteId] || 'your website';
        if (websiteFilter.value && websiteFilter.value !== websiteId) {
          websiteFilter.value = websiteId;
          syncUrlFilter(websiteId);
        }
        if (created) {
          forms = deduplicateAndSortForms([created, ...forms]);
          if (typeof dashboardFormCount === 'number' && dashboardFormCount < forms.length) {
            dashboardFormCount = forms.length;
          }
          renderForms();
        }
        showToast(`Form created for ${createdName}`, 'success');
        closeModal();
        await loadForms({ preserveForm: created });
      }
    } catch (err) {
      showFormError(err.message);
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = 'Save form';
    }
  }

  saveBtn.addEventListener('click', saveForm);
  if (formEl) {
    formEl.addEventListener('submit', (e) => {
      e.preventDefault();
      saveForm();
    });
  }

  function showFormError(msg) {
    modalError.textContent = msg;
    modalError.classList.add('is-visible');
  }

  window.editForm = function (id) {
    Api.getForm(id).then(({ form }) => openModal('edit', form)).catch((e) => showToast(e.message, 'error'));
  };

  window.deleteForm = async function (id, name) {
    if (!confirm(`Delete "${name}"? This also deletes all of its submissions. This cannot be undone.`)) return;
    try {
      await Api.deleteForm(id);
      forms = forms.filter((f) => f.id !== id);
      if (typeof dashboardFormCount === 'number' && dashboardFormCount > 0) {
        dashboardFormCount = Math.max(forms.length, dashboardFormCount - 1);
      }
      renderForms();
      showToast('Form deleted', 'success');
      await loadForms();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  window.toggleForm = async function (id, enabled) {
    try {
      await Api.updateForm(id, { enabled });
      forms = forms.map((f) => (f.id === id ? { ...f, enabled } : f));
      renderForms();
      showToast(enabled ? 'Form enabled' : 'Form disabled', 'success');
      await loadForms();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  function htmlAttribute(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function inputSnippet(field, index) {
    const id = `handles-${field.name}-${index}`;
    const required = field.required ? ' required' : '';
    const label = escapeHtml(field.label || field.name);
    const name = htmlAttribute(field.name);
    const fieldId = htmlAttribute(id);

    if (field.type === 'textarea') {
      return `  <label for="${fieldId}">${label}</label>\n` +
        `  <textarea id="${fieldId}" name="${name}"${required}></textarea>`;
    }
    if (field.type === 'select') {
      return `  <label for="${fieldId}">${label}</label>\n` +
        `  <select id="${fieldId}" name="${name}"${required}>\n` +
        `    <option value="">Select ${label}</option>\n` +
        `  </select>`;
    }
    if (field.type === 'checkbox') {
      return `  <label><input type="checkbox" id="${fieldId}" name="${name}" value="true"${required}> ${label}</label>`;
    }
    return `  <label for="${fieldId}">${label}</label>\n` +
      `  <input type="${field.type || 'text'}" id="${fieldId}" name="${name}"${required}>`;
  }

  window.showSnippet = function (formId) {
    const form = formsById[formId];
    if (!form) {
      showToast('Form details are still loading. Try again.', 'error');
      return;
    }

    const backendOrigin = (typeof API_BASE_URL === 'string' && API_BASE_URL)
      ? API_BASE_URL
      : window.location.origin;
    const scriptUrl = `${backendOrigin}/forms.js?websiteId=${encodeURIComponent(form.websiteId)}`;
    const scriptTag = `<script src="${htmlAttribute(scriptUrl)}"><\/script>`;
    const formTag = `data-handles-form="${formId}"`;
    document.getElementById('scriptSnippet').textContent = scriptTag;
    document.getElementById('formSnippet').textContent = formTag;
    const fields = normalizeFormFields(form.fields).map(inputSnippet).join('\n\n');
    document.getElementById('fullSnippet').textContent =
`${scriptTag}

<form ${formTag}>
${fields}
  <button type="submit">Send</button>
</form>`;
    snippetModal.classList.add('is-open');
  };
  document.getElementById('closeSnippetBtn').addEventListener('click', () => snippetModal.classList.remove('is-open'));
  document.getElementById('closeSnippetBtn2').addEventListener('click', () => snippetModal.classList.remove('is-open'));
  snippetModal.addEventListener('click', (e) => { if (e.target === snippetModal) snippetModal.classList.remove('is-open'); });

  document.querySelectorAll('.snippet-copy').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.getAttribute('data-copy-target'));
      navigator.clipboard.writeText(target.textContent).then(() => {
        const original = btn.textContent;
        btn.textContent = 'Copied!';
        setTimeout(() => { btn.textContent = original; }, 1500);
      }).catch(() => showToast('Could not copy — please select and copy manually.', 'error'));
    });
  });

  websiteFilter.addEventListener('change', () => {
    syncUrlFilter(websiteFilter.value);
    renderForms();
  });

  if (refreshBtn) {
    refreshBtn.addEventListener('click', () => {
      refreshBtn.disabled = true;
      refreshBtn.textContent = 'Refreshing...';
      loadForms().finally(() => {
        refreshBtn.disabled = false;
        refreshBtn.textContent = 'Refresh';
      });
    });
  }

  wrap.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.getAttribute('data-action');
    const id = btn.getAttribute('data-id');
    if (action === 'clear-filter') {
      websiteFilter.value = '';
      syncUrlFilter('');
      renderForms();
      return;
    }
    if (action === 'refresh') {
      loadForms();
      return;
    }
    if (action === 'open-create') {
      document.getElementById('openCreateBtn').click();
      return;
    }
    const form = formsById[id];
    if (!form) return;
    if (action === 'snippet') showSnippet(id);
    else if (action === 'edit') editForm(id);
    else if (action === 'toggle') toggleForm(id, form.enabled === false);
    else if (action === 'delete') deleteForm(id, form.name);
  });

  async function loadForms(options = {}) {
    const seq = ++loadSequence;
    try {
      const [websitesRes, formsRes, dashboardRes] = await Promise.all([
        Api.listWebsites(),
        Api.listForms(),
        Api.getDashboard().catch(() => null)
      ]);
      if (seq !== loadSequence) return;

      websites = Array.isArray(websitesRes && websitesRes.websites) ? websitesRes.websites : [];
      const fetchedForms = Array.isArray(formsRes && formsRes.forms) ? formsRes.forms : [];

      const merged = options.preserveForm && options.preserveForm.id
        ? [options.preserveForm, ...fetchedForms]
        : fetchedForms;
      forms = deduplicateAndSortForms(merged);

      dashboardFormCount = (dashboardRes && dashboardRes.stats && typeof dashboardRes.stats.totalForms === 'number')
        ? dashboardRes.stats.totalForms
        : null;

      const currentSelectedWebsite = filterInitialized ? websiteFilter.value : (initialWebsiteId || websiteFilter.value);
      filterInitialized = true;
      websiteFilter.innerHTML = '<option value="">All websites</option>' +
        websites.map((w) => `<option value="${safeAttr(w.id)}">${escapeHtml(w.name)}</option>`).join('');
      if (currentSelectedWebsite && websites.some((w) => w.id === currentSelectedWebsite)) {
        websiteFilter.value = currentSelectedWebsite;
      } else {
        websiteFilter.value = '';
      }

      renderForms();
    } catch (err) {
      if (seq !== loadSequence) return;
      if (formsCountEl) formsCountEl.textContent = '';
      wrap.innerHTML = `<div class="empty-state"><h3>Couldn't load forms</h3><p>${escapeHtml(err.message)}</p><button type="button" class="btn btn-secondary" data-action="refresh">Try again</button></div>`;
    }
  }

  loadForms();
})();
