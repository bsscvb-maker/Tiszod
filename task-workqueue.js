'use strict';

{
  const get = id => document.getElementById(id);
  const scopes = [...document.querySelectorAll('[data-work-scope]')];
  const priorityLabels = { tier1: 'High', tier2: 'Medium', tier3: 'Low' };
  const intakePriorities = { High: 'tier1', Medium: 'tier2', Low: 'tier3' };
  const sharedStates = { ready: 'Not started', working: 'In progress', waiting: 'Waiting', done: 'Completed' };
  let scope = 'active';
  let intake = [];
  let intakeError = '';
  let intakeLoading = false;
  let intakeLoaded = false;
  let intakeRequest;
  let scanRunning = false;
  const savingTasks = new Set();
  let intakeRevision = 0;
  let intakeWrites = 0;
  let renderedRows = '';
  const contextSection = 'Task Context Options';
  const defaultContexts = ['AbbVie', 'Allergan', 'Amazon', 'BoneShakers Social Club', 'IQVIA',
    'Life Protect 24/7', 'Triton Stone', 'Not applicable'];
  const contextKey = name => name.trim().toLowerCase();
  let savedContexts = new Map();
  let contextReady = false;
  let contextBusy = false;

  function contextOptions(items) {
    const options = new Map();
    for (const name of [...defaultContexts, ...items.map(item => item.company)]) {
      if (typeof name === 'string' && name.trim() && !options.has(contextKey(name))) {
        options.set(contextKey(name), name.trim());
      }
    }
    for (const [key, name] of savedContexts) {
      if (name === null) options.delete(key);
      else if (typeof name === 'string') options.set(key, name);
    }
    return [...options.values()].sort((a,b) => a.localeCompare(b));
  }

  async function loadContexts() {
    const api = taskPreferences();
    if (!api || contextBusy) return;
    contextBusy = true;
    try {
      savedContexts = await api.recover(contextSection, []);
      contextReady = true;
    } catch (error) {
      showError('Could not load context options. ' + error.message);
    } finally {
      contextBusy = false;
      renderWork();
    }
  }

  async function saveContexts(entries) {
    const api = taskPreferences();
    if (!api || !contextReady || contextBusy) throw Error('Connect the private workbook and try again.');
    contextBusy = true;
    try {
      await api.save(contextSection, entries);
      for (const [key, value] of entries) savedContexts.set(key, value);
    } finally {
      contextBusy = false;
    }
  }

  async function editContexts() {
    await loadContexts();
    const dialog = get('workContexts');
    const list = get('workContextList');
    const input = get('workContextName');
    const feedback = get('workContextFeedback');
    const save = get('workContextSave');
    const remove = get('workContextRemove');
    const close = get('workContextClose');

    function updateList(selected = '') {
      list.replaceChildren(new Option('Add a new option', ''),
        ...contextOptions([...sharedItems(), ...intake]).map(name => new Option(name, name)));
      list.value = selected;
      list.onchange();
    }

    list.onchange = () => {
      input.value = list.value;
      save.textContent = list.value ? 'Save name' : 'Add option';
      remove.disabled = !list.value;
      feedback.textContent = '';
    };
    async function changeOption(removing) {
      const previous = list.value;
      const name = input.value.trim();
      const key = contextKey(name);
      const oldKey = contextKey(previous);
      if (!removing && (!name || key === '__other')) {
        feedback.textContent = 'Enter a name for the option.';
        return;
      }
      if (!removing && key !== oldKey && [...list.options].some(option => contextKey(option.value) === key)) {
        feedback.textContent = 'This option already exists.';
        return;
      }
      const changes = [];
      if (previous && (removing || key !== oldKey)) changes.push([oldKey, null]);
      if (!removing) changes.push([key, name]);
      if (!changes.length) return;
      for (const control of [list, input, save, remove, close]) control.disabled = true;
      try {
        await saveContexts(changes);
        renderWork();
        updateList(removing ? '' : name);
        feedback.textContent = removing ? 'Option removed.' : 'Option saved.';
      } catch (error) {
        feedback.textContent = error.message;
      } finally {
        for (const control of [list, input, save, close]) control.disabled = false;
        remove.disabled = !list.value;
      }
    }
    get('workContextForm').onsubmit = event => { event.preventDefault(); void changeOption(false); };
    remove.onclick = () => void changeOption(true);
    close.onclick = () => dialog.close();
    dialog.oncancel = event => { if (contextBusy) event.preventDefault(); };
    updateList();
    dialog.showModal();
  }

  function make(tag, text, className) {
    const node = document.createElement(tag);
    node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function service() {
    if (window.parent === window || !window.parent.taskIntake) return null;
    return window.parent.taskIntake;
  }

  function addedLabel(value) {
    if (!value) return 'Date unavailable';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? 'Date unavailable' : noteStamp(date);
  }

  const addedDate = new Intl.DateTimeFormat('en-US', {timeZone:'America/New_York', month:'short', day:'numeric', year:'numeric'});
  const addedTime = new Intl.DateTimeFormat('en-US', {timeZone:'America/New_York', hour:'numeric', minute:'2-digit'});

  function addedColumns(value) {
    const date = new Date(value);
    if (!value || Number.isNaN(date.getTime())) return ['—', '—'];
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return [addedDate.format(new Date(value + 'T12:00:00Z')), '—'];
    return [addedDate.format(date), addedTime.format(date)];
  }

  function sharedItems() {
    return tasks.map(task => {
      const details = meta(task);
      const status = statusOf(task);
      const reviewChoice = details.reviewChoice || (details.needsReview === false ? 'Accepted' : 'Needs review');
      return {
        title: task.text, notes: details.notes, added: task.createdAt, project: details.project,
        updates: details.updates || [],
        priority: tierOf(task), due: details.due, status: sharedStates[status],
        complete: status === 'done', review: reviewChoice === 'Needs review', reviewChoice, company: details.company, task
      };
    });
  }

  function inScope(item, filter = scope) {
    if (item.status === 'Dismissed') return false;
    if (filter === 'complete') return item.complete;
    if (item.complete) return false;
    if (filter === 'review') return item.review;
    if (filter === 'overdue') return Boolean(item.due && item.due < dateKey());
    return true;
  }

  function category(item) {
    if (item.project) return item.project;
    if (/return|refund|return label/i.test(item.title)) return 'Returns';
    if (/\bdog\b|honey|millie|lilly|lily|vaccine|vaccinat|veterinar|\bpet\b/i.test(item.title)) return 'Pets';
    if (/interview|recruiter|resume|job application|career|employment|\bAmazon\b.*\bpreparation call\b/i.test(item.title)) return 'Career';
    if (/\bfapt\b|school|eligibility|release forms|iep/i.test(item.title)) return 'School paperwork';
    if (/registration|vehicle|mustang|4runner|oil change|tire|wiper|motorcycle|\bram\b/i.test(item.title)) return 'Vehicles';
    if (/hotel|travel|room|flight|reservation/i.test(item.title)) return 'Travel';
    if (/appointment|doctor|medical|prescription/i.test(item.title)) return 'Appointments';
    if (/bill|payment|utility|reconcil|transaction|ledger|budget/i.test(item.title)) return 'Finance';
    if (item.source === 'Board minutes') return 'Board business';
    if (item.source === 'Portal check') return 'Portal maintenance';
    return 'Personal follow-up';
  }

  function compare(a, b) {
    const sort = get('workSort').value;
    if (sort === 'category') return category(a).localeCompare(category(b)) || a.title.localeCompare(b.title);
    if (sort === 'title') return a.title.localeCompare(b.title);
    const byDue = (a.due || '9999').localeCompare(b.due || '9999');
    if (sort === 'due') {
      const rank = {tier1:0,tier2:1,tier3:2};
      return byDue || ((rank[a.priority] ?? 3) - (rank[b.priority] ?? 3)) || a.title.localeCompare(b.title);
    }
    const addedAt = item => new Date(item.added || 0).getTime() || 0;
    return addedAt(b) - addedAt(a);
  }

  function activeSummary(items) {
    const active = items.filter(item => inScope(item, 'active'));
    return {
      total: active.length,
      counts: Object.keys(priorityLabels).map(priority =>
        active.filter(item => item.priority === priority).length)
    };
  }

  function renderWork() {
    const items = [...sharedItems(), ...intake];
    const counts = Object.fromEntries(scopes.map(button => {
      const filter = button.dataset.workScope;
      return [filter, items.filter(item => inScope(item, filter)).length];
    }));
    if (ready && intakeLoaded && !intakeError && window.parent !== window) {
      window.parent.postMessage({type: 'tiszod-task-counts', ...activeSummary(items)}, location.origin);
    }
    get('workSummary').textContent = busy && !ready ? 'Loading tasks…'
      : counts.active + ' active · ' + counts.review + ' need review';
    get('workNew').disabled = busy || !ready;
    const manageContexts = get('workManageContexts');
    if (manageContexts) manageContexts.disabled = !contextReady || contextBusy || !taskPreferences();
    get('workRefresh').disabled = busy || intakeLoading || scanRunning;
    get('workRefresh').textContent = scanRunning ? 'Checking email…' : 'Refresh';
    for (const button of scopes) {
      const filter = button.dataset.workScope;
      button.setAttribute('aria-pressed', String(filter === scope));
      button.querySelector('span').textContent = counts[filter];
    }

    const query = get('workSearch').value.trim().toLowerCase();
    const priority = get('workPriority').value;
    const visible = items.filter(item => inScope(item)
      && (!priority || item.priority === priority)
      && [item.title, item.description, item.notes, category(item)].filter(Boolean).join(' ').toLowerCase().includes(query)
    ).sort(compare);

    const results = get('workResults');
    const contexts = contextOptions(items);
    const rowsKey = JSON.stringify(visible.length ? [visible, items.map(category), contexts] : [busy || intakeLoading]);
    if (rowsKey === renderedRows) return;
    renderedRows = rowsKey;
    results.replaceChildren();
    if (!visible.length) {
      const message = busy || intakeLoading ? 'Loading tasks…' : 'No tasks match this view.';
      results.append(make('p', message, 'work-empty'));
      return;
    }
    const heading = make('div', '', 'work-column-head');
    for (const label of ['Date added', 'Time', 'Task description', 'Organization / Context', 'Category', 'Due date', 'Priority', 'Review', 'Actions']) {
      heading.append(make('span', label));
    }
    results.append(heading);
    const availableCategories = [...new Set([
      'Appointments', 'Board business', 'Career', 'Finance', 'Personal follow-up', 'Pets',
      'Portal maintenance', 'Returns', 'School paperwork', 'Travel', 'Uncategorized', 'Vehicles',
      ...items.map(category)
    ])].sort((a,b) => a.localeCompare(b));
    for (const item of visible) results.append(taskRow(item, availableCategories, contexts));
  }

  function showError(message) {
    const feedback = get('workFeedback');
    feedback.dataset.tone = 'error';
    feedback.textContent = message;
    feedback.hidden = !message;
  }

  function statusChanged() {
    const message = get('message');
    const error = [message.classList.contains('error') ? message.textContent : '', intakeError].filter(Boolean).join(' ');
    if (error) showError(error);
    else if (get('workFeedback').dataset.tone === 'error') showError('');
    renderWork();
  }

  function destination(item) {
    const labels = { 'President email': 'President inbox', 'Club email': 'BSSC inbox', 'Portal check': 'Administration' };
    if (item.task) {
      const link = meta(item.task).links?.find(value => /^https:\/\//i.test(value));
      return { label: link ? 'Task attachment' : 'Task Tracker', link };
    }
    const source = (labels[item.source] || item.source || 'Task Tracker').replace(/@gmail\.com(?:\s+inbox)?$/i, '').replace(/\s+inbox$/i, '');
    return { label: source, link: item.link };
  }


  function emailSource(item) {
    return Boolean(item.id && /^https:\/\/mail\.google\.com\//i.test(item.link || ''));
  }

  function openEmail(item) {
    const dialog = get('workEmail');
    get('workEmailTitle').textContent = 'Email details';
    const content = get('workEmailBody');
    const original = get('workEmailOriginal');
    const preview = make('div', 'Loading email…', 'work-email-preview');
    preview.setAttribute('aria-live', 'polite');
    content.replaceChildren();
    if (item.description) content.append(make('p', item.description, 'work-review-description'));
    content.append(preview);
    original.href = item.link;

    const remove = get('workEmailDelete');
    const cancel = get('workEmailDeleteCancel');
    const feedback = get('workEmailDeleteFeedback');
    const close = get('workEmailClose');
    function resetDelete() {
      remove.textContent = 'Delete entry';
      cancel.hidden = true;
      feedback.textContent = '';
    }
    resetDelete();
    cancel.onclick = () => {
      resetDelete();
      remove.focus();
    };
    dialog.oncancel = event => {
      if (remove.disabled) event.preventDefault();
    };
    remove.onclick = async () => {
      if (cancel.hidden) {
        remove.textContent = 'Confirm delete';
        cancel.hidden = false;
        feedback.textContent = 'Remove this entire entry from the Task Tracker? The original email will stay in Gmail.';
        return;
      }
      remove.disabled = cancel.disabled = close.disabled = true;
      feedback.textContent = 'Deleting entry…';
      const deleted = await saveIntake(item, 'Dismissed');
      remove.disabled = cancel.disabled = close.disabled = false;
      if (deleted) {
        dialog.close();
        get('workDetails').close();
      } else {
        feedback.textContent = 'Could not confirm deletion. Try again.';
      }
    };
    dialog.showModal();
    void loadEmail(item, preview);
  }

  async function loadEmail(item, preview) {
    const api = service();
    const message = make('section', '', 'work-source');
    message.setAttribute('aria-label', 'Email text');
    if (/^https:\/\/mail\.google\.com\//i.test(item.link || '')) {
      const original = make('a', 'Open original in Gmail');
      original.href = item.link;
      original.target = '_blank';
      original.rel = 'noopener noreferrer';
      message.append(original);
    }
    const savedText = make('div', 'Loading saved email…');
    message.append(savedText);
    async function showSavedEmail() {
      try {
        const snapshot = await api?.preview?.(item.id);
        const messages = Array.isArray(snapshot?.messages) ? snapshot.messages.filter(entry => entry?.text) : [];
        if (!messages.length) {
          savedText.textContent = 'No email text was saved. Open the original in Gmail.';
          return;
        }
        savedText.replaceChildren(...messages.map(entry => {
          const section = make('article');
          const body = make('p', entry.text);
          body.style.whiteSpace = 'pre-wrap';
          body.style.overflowWrap = 'anywhere';
          section.append(make('h3', entry.subject || 'Email'), make('p', [entry.sender, entry.date].filter(Boolean).join(' · ')), body);
          return section;
        }));
      } catch {
        savedText.textContent = 'The saved email could not be loaded. Open the original in Gmail.';
      }
    }
    const status = make('p', 'Loading screenshot…');
    status.setAttribute('role', 'status');
    const image = document.createElement('img');
    image.alt = 'Screenshot of the original email';
    image.style.cssText = 'max-width:100%;height:auto;margin:12px 0';
    const viewport = make('div', '', 'work-screenshot-viewport');
    viewport.append(image);
    const zoom = make('button', 'Enlarge screenshot', 'work-view-email');
    zoom.type = 'button';
    zoom.hidden = true;
    zoom.setAttribute('aria-pressed', 'false');
    zoom.onclick = () => {
      const enlarged = zoom.getAttribute('aria-pressed') === 'true';
      zoom.setAttribute('aria-pressed', String(!enlarged));
      zoom.textContent = enlarged ? 'Enlarge screenshot' : 'Fit screenshot';
      image.style.maxWidth = enlarged ? '100%' : 'none';
      image.style.width = enlarged ? '' : Math.round(image.naturalWidth * 1.5) + 'px';
      if (enlarged) viewport.scrollLeft = 0;
    };
    image.hidden = true;
    const picker = document.createElement('input');
    picker.type = 'file';
    picker.accept = 'image/jpeg,image/png,image/webp';
    const label = make('label', 'Add or replace screenshot');
    label.append(picker);
    const paste = make('button', 'Paste screenshot', 'work-view-email');
    paste.type = 'button';
    const retry = make('button', 'Retry loading screenshot', 'work-view-email');
    retry.type = 'button';
    retry.hidden = true;
    async function show(data) {
      image.hidden = zoom.hidden = true;
      if (!data) {
        image.removeAttribute('src');
        status.textContent = 'No screenshot attached.';
        return;
      }
      image.src = data;
      try {
        await image.decode();
      } catch {
        throw Error('The saved screenshot could not be displayed. Upload a replacement.');
      }
      image.hidden = zoom.hidden = false;
      status.textContent = '';
    }
    let saving = false;
    async function save(file) {
      if (!file || saving) return;
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 750000) {
        status.textContent = 'Use a JPEG, PNG, or WebP screenshot smaller than 750 KB.';
        return;
      }
      saving = picker.disabled = paste.disabled = retry.disabled = true;
      status.textContent = 'Saving screenshot…';
      try {
        const data = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(Error('Could not read the screenshot.'));
          reader.readAsDataURL(file);
        });
        const candidate = new Image();
        candidate.src = data;
        await candidate.decode();
        await api.saveScreenshot(item.id, data);
        await show(data);
        retry.hidden = true;
        status.textContent = 'Screenshot saved.';
      } catch (error) {
        status.textContent = error.message;
      } finally {
        saving = picker.disabled = paste.disabled = retry.disabled = false;
        picker.value = '';
      }
    }
    picker.onchange = () => void save(picker.files[0]);
    paste.onclick = () => {
      paste.focus();
      status.textContent = 'Press Ctrl+V or Command+V to paste the screenshot.';
    };
    paste.onpaste = event => {
      const file = [...event.clipboardData.files].find(file => file.type.startsWith('image/'));
      if (file) {
        event.preventDefault();
        void save(file);
      }
    };
    async function readScreenshot() {
      retry.hidden = true;
      picker.disabled = paste.disabled = true;
      status.textContent = 'Loading screenshot…';
      try {
        if (!api?.screenshot) throw Error('Reconnect to the portal to load this screenshot.');
        await show(await api.screenshot(item.id));
      } catch (error) {
        status.textContent = error.message;
        retry.hidden = false;
      } finally {
        picker.disabled = paste.disabled = !api?.saveScreenshot;
      }
    }
    retry.onclick = () => void readScreenshot();
    preview.replaceChildren(message, zoom, viewport, status, retry, label, paste);
    await Promise.all([showSavedEmail(), readScreenshot()]);
  }

  function emailButton(item) {
    const button = make('button', 'View email', 'work-view-email');
    button.type = 'button';
    button.setAttribute('aria-label', 'View email for ' + item.title);
    button.onclick = () => openEmail(item);
    return button;
  }

  function sourceDetails(item) {
    const details = make('section', '', 'work-source');
    details.append(make('h3', 'Source details'), make('p', item.source || 'Added in Task Tracker'));
    if (/^https:\/\//i.test(item.link || '')) {
      const link = make('a', 'Open original');
      link.href = item.link;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      details.append(link);
    }
    return details;
  }

  async function saveIntake(item, status, adjustments = {}) {
    intakeWrites++;
    intakeRevision++;
    try {
      await service().update(item.id, { status, ...adjustments });
      const saved = (await service().read()).find(row => row[0] === item.id);
      if (!saved || (status !== undefined && saved[6] !== status)
        || (adjustments.title !== undefined && saved[2] !== adjustments.title)
        || (adjustments.due !== undefined && (saved[4] || '') !== adjustments.due)
        || (adjustments.priority && saved[8] !== adjustments.priority)
        || (adjustments.category !== undefined && (saved[11] || '') !== adjustments.category)
        || (adjustments.reviewChoice !== undefined && saved[12] !== adjustments.reviewChoice)
        || (adjustments.company !== undefined && saved[13] !== adjustments.company)
        || (adjustments.notes !== undefined && (saved[14] || '') !== adjustments.notes)
        || (adjustments.description !== undefined && (saved[15] || '') !== adjustments.description)) {
        throw new Error('The change could not be verified. Refresh and try again.');
      }
      if (adjustments.title !== undefined) item.title = adjustments.title;
      if (adjustments.due !== undefined) item.due = adjustments.due;
      if (adjustments.priority) item.priority = intakePriorities[adjustments.priority];
      if (adjustments.category !== undefined) item.project = adjustments.category;
      if (adjustments.company !== undefined) item.company = adjustments.company;
      if (adjustments.reviewChoice !== undefined) item.reviewChoice = adjustments.reviewChoice;
      if (adjustments.notes !== undefined) item.notes = adjustments.notes;
      if (adjustments.description !== undefined) item.description = adjustments.description;
      item.status = saved[6];
      item.complete = saved[6] === 'Done';
      item.review = item.reviewChoice === 'Needs review';
      renderWork();
      return true;
    } catch (error) {
      showError(error.message);
      return false;
    } finally {
      intakeWrites--;
    }
  }

  function openDetails(item) {
    get('workDetailTitle').textContent = item.title;
    const body = get('workDetailBody');
    body.replaceChildren(make('p', [item.status, addedLabel(item.added), item.due ? dateLabel(item.due) : 'No due date'].join(' · ')));
    if (item.description) body.append(make('p', item.description, 'work-review-description'));
    if (emailSource(item)) {
      const preview = make('section', '', 'work-email-preview');
      preview.setAttribute('aria-label', 'Email screenshot');
      body.append(preview);
      void loadEmail(item, preview);
    }
    body.append(make('p', 'Category: ' + category(item)));
    if (item.task && item.notes) body.append(make('p', item.notes));
    if (item.updates?.length) {
      const updates = make('details', '', 'work-source');
      updates.open = true;
      updates.append(make('summary', 'Progress notes (' + item.updates.length + ')'));
      for (const update of [...item.updates].reverse()) {
        updates.append(make('p', noteStamp(update.at) + ' · ' + update.text));
      }
      body.append(updates);
    }
    if (item.task) {
      const links = meta(item.task).links;
      if (links?.length) body.append(...links.map(link => sourceDetails({ link, source: 'Task attachment' })));
    } else if (!emailSource(item)) {
      body.append(sourceDetails(item));
    }
    if (item.task) {
      const edit = make('button', 'Edit task');
      edit.onclick = () => { get('workDetails').close(); open(item.task); };
      const addNote = make('button', 'Add note');
      addNote.onclick = () => { get('workDetails').close(); openNote(item.task); };
      body.append(edit, addNote);
    } else {
      const titleLabel = make('label', 'Task title ');
      const titleInput = document.createElement('input');
      titleInput.type = 'text';
      titleInput.value = item.title;
      titleInput.required = true;
      titleLabel.append(titleInput);
      const dueLabel = make('label', 'Due date ');
      const due = document.createElement('input');
      due.type = 'date';
      due.value = item.due || '';
      dueLabel.append(due);
      const priorityLabel = make('label', 'Priority ');
      const priority = document.createElement('select');
      Object.keys(intakePriorities).forEach(value => priority.add(new Option(value)));
      priority.value = priorityLabels[item.priority] || 'Medium';
      priorityLabel.append(priority);
      const descriptionLabel = make('label', 'Task description / next action');
      const description = make('textarea', '', 'work-description-input');
      description.rows = 3;
      description.maxLength = 10000;
      description.value = item.description || '';
      descriptionLabel.append(description);
      const notesLabel = make('label', 'Notes ');
      const notes = document.createElement('textarea');
      notes.rows = 5;
      notes.maxLength = 10000;
      notes.value = item.notes || '';
      notes.style.cssText = 'display:block;width:100%;resize:vertical';
      notesLabel.append(notes);
      const save = make('button', 'Save changes');
      save.type = 'button';
      const feedback = make('p', '', 'work-edit-feedback');
      feedback.setAttribute('role', 'status');
      save.onclick = async () => {
        const title = titleInput.value.trim();
        if (!title) {
          feedback.textContent = 'Enter a task title.';
          titleInput.focus();
          return;
        }
        const adjustments = {
          title: title === item.title ? undefined : title,
          due: due.value === (item.due || '') ? undefined : due.value,
          description: description.value.trim() === (item.description || '') ? undefined : description.value.trim(),
          notes: notes.value === (item.notes || '') ? undefined : notes.value,
          priority: priority.value === (priorityLabels[item.priority] || 'Medium') ? undefined : priority.value
        };
        if (Object.values(adjustments).every(value => value === undefined)) {
          get('workDetails').close();
          return;
        }
        save.disabled = true;
        if (await saveIntake(item, undefined, adjustments)) {
          const notice = get('workFeedback');
          notice.dataset.tone = 'success';
          notice.textContent = 'Task changes saved.';
          notice.hidden = false;
          get('workDetails').close();
        } else {
          feedback.textContent = get('workFeedback').textContent;
          save.disabled = false;
        }
      };
      body.append(make('h3', 'Update task'), titleLabel, dueLabel, priorityLabel, descriptionLabel, notesLabel, save, feedback);
    }
    const dialog = get('workDetails');
    if (!dialog.open) dialog.showModal();
  }

  async function completeItem(item) {
    const key = item.id || item.task.id;
    const wasComplete = item.complete;
    if (savingTasks.has(key)) return;
    savingTasks.add(key);
    renderWork();
    try {
      if (item.task) {
        await updateStatus(item.task, wasComplete ? 'ready' : 'done');
        const saved = tasks.find(task => task.id === item.task.id);
        if (!saved || (statusOf(saved) === 'done') !== !wasComplete) return;
      } else if (!await saveIntake(item, wasComplete ? 'Open' : 'Done')) return;
      const feedback = get('workFeedback');
      feedback.dataset.tone = 'success';
      feedback.textContent = wasComplete ? 'Task reopened. Moved to All active.' : 'Task completed. Moved to Completed.';
      feedback.hidden = false;
      return true;
    } catch (error) {
      showError(error.message);
    } finally {
      savingTasks.delete(key);
      renderWork();
    }
  }

  function openTaskActions(item) {
    const dialog = get('workTaskActions');
    const title = get('workTaskActionsTitle');
    const message = get('workTaskActionsMessage');
    const complete = get('workTaskComplete');
    const remove = get('workTaskDelete');
    const close = get('workTaskActionsClose');
    title.textContent = item.title;
    message.textContent = '';
    complete.textContent = item.complete ? 'Reopen' : 'Complete';
    complete.hidden = false;
    remove.textContent = 'Delete task';
    close.textContent = 'Cancel';
    let confirming = false;
    const setBusy = busy => {
      complete.disabled = remove.disabled = close.disabled = busy;
    };
    dialog.oncancel = event => {
      if (close.disabled) event.preventDefault();
    };
    close.onclick = () => dialog.close();
    complete.onclick = async () => {
      setBusy(true);
      const saved = await completeItem(item);
      setBusy(false);
      if (saved) dialog.close();
      else message.textContent = get('workFeedback').textContent || 'Could not update the task. Refresh and try again.';
    };
    remove.onclick = async () => {
      if (!confirming) {
        confirming = true;
        complete.hidden = true;
        remove.textContent = 'Confirm delete';
        message.textContent = emailSource(item)
          ? 'Delete this task from the tracker? The original stays in Gmail.'
          : 'Delete this task from the tracker?';
        close.focus();
        return;
      }
      setBusy(true);
      const saved = await deleteTask(item);
      setBusy(false);
      if (saved) dialog.close();
      else message.textContent = get('workFeedback').textContent || 'Could not delete the task. Refresh and try again.';
    };
    dialog.showModal();
  }

  async function deleteTask(item) {
    const key = item.id || item.task.id;
    if (savingTasks.has(key)) return false;
    savingTasks.add(key);
    renderWork();
    try {
      const saved = item.task
        ? await persist(tasks.filter(task => task.id !== item.task.id))
        : await saveIntake(item, 'Dismissed');
      if (!saved) return false;
      const feedback = get('workFeedback');
      feedback.dataset.tone = 'success';
      feedback.textContent = 'Task deleted.';
      feedback.hidden = false;
      return true;
    } catch (error) {
      showError(error.message);
      return false;
    } finally {
      savingTasks.delete(key);
      renderWork();
    }
  }

  function rowSelect(item, label, value, options) {
    const select = make('select', '', 'work-row-field work-' + label.toLowerCase());
    select.setAttribute('aria-label', label + ' for ' + item.title);
    for (const [key, name] of options) select.add(new Option(name, key));
    select.value = value;
    return select;
  }

  async function saveRowChanges(item, {category:group, due, priority, review, company}) {
    if (!item.task) {
      return saveIntake(item, review === undefined ? undefined : review === 'Needs review' ? 'Needs review' : 'Open', {category:group, due, priority:priorityLabels[priority], reviewChoice:review, company});
    }
    const task = tasks.find(record => record.id === item.task.id);
    if (!task) throw Error('This task is no longer available.');
    const details = meta(task);
    if (group !== undefined) details.project = group;
    if (due !== undefined) details.due = due;
    if (review !== undefined) { details.reviewChoice = review; details.needsReview = review === 'Needs review'; }
    if (company !== undefined) details.company = company;
    const tier = priority || tierOf(task);
    if (priority) details.priority = priority;
    return persist(tasks.map(record => record === task ? {
      ...record, notes:pack(details), tier:statusOf(task) === 'done' ? 'parked' : tier,
      previousTier:tier, updatedAt:new Date().toISOString()
    } : record));
  }

  function taskRow(item, availableCategories, contexts) {
    const row = make('article', '', 'work-row');
    const task = make('div', '', 'work-task');
    const title = make('button', item.title, 'work-title');
    title.type = 'button';
    title.onclick = () => {
      try {
        openDetails(item);
      } catch (error) {
        showError('Could not open task details. ' + error.message);
      }
    };
    task.append(title);
    const description = item.description?.trim() || item.notes?.trim();
    if (description) {
      task.append(make('p', description, 'work-review-description'));
    } else if (emailSource(item)) {
      task.append(make('p', 'Open the email for context and add the next action in task details.', 'work-review-description'));
    }
    if (emailSource(item)) task.append(emailButton(item));
    const [date, time] = addedColumns(item.added);
    const added = make('span', date, 'work-added');
    const clock = make('span', time, 'work-time');
    const group = rowSelect(item, 'Category', category(item), availableCategories.map(name => [name, name]));
    const due = make('input', '', 'work-row-field work-due');
    due.type = 'date';
    due.value = item.due || '';
    due.setAttribute('aria-label', 'Due date for ' + item.title);
    due.classList.toggle('work-late', inScope(item, 'overdue'));
    const priorityOptions = Object.entries(priorityLabels);
    if (item.task && item.priority && !priorityLabels[item.priority]) priorityOptions.push([item.priority, item.priority]);
    if (!item.priority) priorityOptions.unshift(['', '—']);
    const priority = rowSelect(item, 'Priority', item.priority || '', priorityOptions);
    const review = rowSelect(item, 'Review', item.reviewChoice, [
      ['Needs review', 'Needs review'], ['Accepted', 'Accepted'], ['Declined', 'Declined']
    ]);
    review.dataset.state = item.reviewChoice.toLowerCase().replace('needs ', '');
    review.disabled = item.complete;
    const options = contexts.map(name => [name, name]);
    if (item.company && !contexts.includes(item.company)) options.unshift([item.company, item.company]);
    const company = rowSelect(item, 'Organization / Context', item.company || '', [
      ['', 'Pick a context'], ...options, ['__other', 'Other…']
    ]);
    company.className = 'work-row-field work-company';
    company.dataset.unset = String(!item.company);
    const fields = [group, due, priority, review, company];
    async function apply(field, previous, changes) {
      row.setAttribute('aria-busy', 'true');
      fields.forEach(control => { control.disabled = true; });
      actionButton.disabled = true;
      try {
        if (changes.newContext) await saveContexts([[contextKey(changes.company), changes.company]]);
        if (!await saveRowChanges(item, changes)) field.value = previous;
        if (changes.newContext) { renderedRows = ''; renderWork(); }
      } catch (error) {
        field.value = previous;
        showError(error.message);
      } finally {
        fields.forEach(control => { control.disabled = control === review && item.complete; });
        actionButton.disabled = false;
        row.removeAttribute('aria-busy');
      }
    }
    group.onchange = () => apply(group, category(item), {category:group.value});
    due.onchange = () => apply(due, item.due || '', {due:due.value});
    const priorityColors = {
      tier1: ['#f8d7da', '#70202b', '#e6a3ac'],
      tier2: ['#fff0b8', '#554000', '#e6cc72'],
      tier3: ['#d3f0dc', '#205638', '#9ad2ac']
    };
    function paintPriority() {
      const colors = priorityColors[priority.value];
      ['background-color', 'color', 'border-color'].forEach((property, index) => {
        if (colors) priority.style.setProperty(property, colors[index], 'important');
        else priority.style.removeProperty(property);
      });
    }
    paintPriority();
    priority.onchange = async () => {
      paintPriority();
      try {
        await apply(priority, item.priority || '', {priority:priority.value});
      } finally {
        paintPriority();
      }
    };
    review.onchange = () => apply(review, item.reviewChoice, {review:review.value});
    company.onchange = () => {
      const previous = item.company || '';
      if (company.value !== '__other') return apply(company, previous, {company:company.value});
      const name = window.prompt('Organization or context name')?.trim();
      company.value = previous;
      if (!name) return;
      if (name.length > 120 || contextKey(name) === '__other') {
        showError('Enter a context name of up to 120 characters.');
        return;
      }
      const existing = contexts.find(option => contextKey(option) === contextKey(name));
      const value = existing || name;
      const key = contextKey(value);
      const saved = savedContexts.get(key);
      const reusable = typeof saved === 'string' || (saved === undefined && defaultContexts.some(option => contextKey(option) === key));
      return apply(company, previous, {company:value, newContext:!reusable});
    };
    const done = make('div', '', 'work-done');
    const actionButton = make('button', 'Actions', 'work-view-email work-row-actions');
    actionButton.type = 'button';
    actionButton.disabled = savingTasks.has(item.id || item.task.id);
    actionButton.setAttribute('aria-label', 'Actions for ' + item.title);
    actionButton.setAttribute('aria-haspopup', 'dialog');
    actionButton.onclick = () => openTaskActions(item);
    done.append(actionButton);
    row.append(added, clock, task, company, group, due, priority, review, done);
    return row;
  }

  const reviewedSuggestions = new Set();

  function offerCompletion() {
    if (document.hidden || document.querySelector('dialog[open]')) return;
    const proposal = intake.find(item => inScope(item, 'active') && item.evidence && !reviewedSuggestions.has(item.id));
    if (!proposal) return;
    reviewedSuggestions.add(proposal.id);
    const dialog = get('workDetails');
    get('workDetailTitle').textContent = 'Confirm task completion';
    const body = get('workDetailBody');
    body.replaceChildren(make('strong', proposal.title), make('p', proposal.evidence));
    if (/^https:\/\//i.test(proposal.evidenceLink)) {
      const link = make('a', 'Open matching record');
      link.href = proposal.evidenceLink;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      body.append(link);
    }
    const later = make('button', 'Keep open');
    later.onclick = () => dialog.close();
    const complete = make('button', 'Confirm complete');
    const feedback = make('p', '');
    feedback.setAttribute('role', 'status');
    complete.onclick = async () => {
      complete.disabled = true;
      if (await saveIntake(proposal, 'Done')) dialog.close();
      else {
        feedback.textContent = get('workFeedback').textContent;
        complete.disabled = false;
      }
    };
    body.append(complete, later, feedback);
    dialog.showModal();
  }

  function refreshIntake() {
    const api = service();
    if (intakeRequest) return intakeRequest;
    if (!api?.ready() || intakeWrites) return;
    intakeRequest = readIntake(api).finally(() => { intakeRequest = undefined; });
    return intakeRequest;
  }

  async function readIntake(api) {
    const revision = intakeRevision;
    intakeLoading = true;
    renderWork();
    try {
      const rows = await api.read();
      if (revision !== intakeRevision) return;
      const unique = new Map();
      for (const [id, source, title, , due, link, status, added, priority, evidence, evidenceLink, project, decision, company, notes, description] of rows) {
        if (!id || !title || unique.has(id)) continue;
        const reviewChoice = decision || (status === 'Open' || status === 'Done' ? 'Accepted' : 'Needs review');
        unique.set(id, {id, source, title, added, due, link, status, project, company, evidence, evidenceLink, notes, description,
          priority:intakePriorities[priority] || 'tier3', reviewChoice, review:reviewChoice === 'Needs review', complete:status === 'Done'});

      }
      intake = [...unique.values()];
      intakeLoaded = true;
      intakeError = '';
    } catch (error) {
      intakeError = 'Could not load incoming tasks. ' + error.message;
    } finally {
      intakeLoading = false;
      statusChanged();
      offerCompletion();
    }
  }

  async function refreshWork() {
    if (scanRunning) return;
    const mailbox = get('workMailboxCheck');
    const status = get('workMailboxStatus');
    const report = (message, progress) => {
      status.textContent = message;
      if (progress?.total) mailbox.style.setProperty('--mail-progress', (100 * progress.finished / progress.total) + '%');
    };
    scanRunning = true;
    mailbox.hidden = false;
    mailbox.style.setProperty('--mail-progress', '0%');
    mailbox.dataset.checking = 'true';
    report('Checking email…');
    renderWork();
    try {
      const savedTasks = Promise.allSettled([load(), refreshIntake(), loadContexts()]);
      if (!window.requestTaskEmailCheck) throw Error('Email checking is unavailable. Reload the portal and try again.');
      const result = await window.requestTaskEmailCheck(report);
      if (result.complete) mailbox.style.setProperty('--mail-progress', '100%');
      report(result.message);
      await savedTasks;
      await refreshIntake();
    } catch (error) {
      report(error.message || 'Could not check email.');
    } finally {
      scanRunning = false;
      mailbox.dataset.checking = 'false';
      renderWork();
    }
  }
  window.refreshTaskQueueSummary = async () => {
    await initialTaskLoad;
    await Promise.all([load(), refreshIntake()]);
    if (!ready || !service()?.ready() || !intakeLoaded || intakeError) {
      throw new Error('Task queue unavailable');
    }
    return activeSummary([...sharedItems(), ...intake]);
  };

  get('workRefresh').onclick = refreshWork;
  get('workNew').onclick = () => open();
  get('workManageContexts')?.addEventListener('click', editContexts);
  get('workEmailClose').onclick = () => get('workEmail').close();
  get('workClose').onclick = () => get('workDetails').close();
  get('workSearch').oninput = renderWork;
  get('workPriority').onchange = renderWork;
  get('workSort').onchange = renderWork;
  for (const button of scopes) {
    button.onclick = () => { scope = button.dataset.workScope; renderWork(); };
  }

  new MutationObserver(statusChanged).observe(get('message'), { attributes: true, childList: true, subtree: true });
  render = () => { fillOptions(); renderWork(); };
  get('legacyTracker').hidden = true;
  get('workDashboard').hidden = false;
  if (window.parent !== window) {
    document.documentElement.classList.add('tracker-embedded');
    get('workDashboard').querySelector('h1').textContent = 'Work queue';
  }
  renderWork();
  refreshIntake();
  loadContexts();
  if (window.parent !== window) {
    window.parent.addEventListener('tiszod-task-intake-ready', refreshIntake);
    window.parent.addEventListener('tiszod-drive-books-connected', refreshIntake);
    window.parent.addEventListener('tiszod-drive-books-connected', loadContexts);
    window.addEventListener('pagehide', () => {
      window.parent.removeEventListener('tiszod-task-intake-ready', refreshIntake);
      window.parent.removeEventListener('tiszod-drive-books-connected', refreshIntake);
      window.parent.removeEventListener('tiszod-drive-books-connected', loadContexts);
    });
    window.setInterval(() => { if (!document.hidden) refreshIntake(); }, 60000);
    get('workDetails').addEventListener('close', offerCompletion);
  }
}
