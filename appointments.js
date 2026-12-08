/* Appointment records live in the signed-in workbook, with card photos in private Drive files. */
(() => {
  'use strict';
  const section = 'Appointments';
  const dashboard = document.getElementById('appointment-dashboard');
  const form = document.getElementById('appointment-form');
  const zone = 'America/New_York';
  const calendarReminderOffsets = ['-P7D', '-P2D', '-P1D', '-PT8H', '-PT1H'];
  const calendarReminderMinutes = [10080, 2880, 1440, 480, 60];
  const dateKey = new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  });
  const dayLabel = new Intl.DateTimeFormat('en-US', {dateStyle: 'full', timeZone: 'UTC'});
  const clockLabel = new Intl.DateTimeFormat('en-US', {timeStyle: 'short', timeZone: 'UTC'});
  const when = record => record.date + ' ' + (record.time || '');
  const name = record => [record.contact, record.organization].filter(Boolean).join(' · ');
  const describe = record => {
    const time = new Date(record.date + 'T' + (record.time || '00:00') + ':00Z');
    const date = dayLabel.format(time);
    return record.time ? date + ' at ' + clockLabel.format(time) + ' Eastern' : date + ' · Time not recorded';
  };
  const load = async () => [...(await thSaved.recover(section, [])).values()]
    .filter(record => record?.contact && record.date)
    .sort((first, second) => when(first).localeCompare(when(second)));

  if (dashboard) {
    const start = window.thStart;
    window.thStart = async function (...args) {
      void load().then(records => {
        const next = records.filter(record => when(record) >= dateKey.format(new Date())).slice(0, 3);
        const rows = next.map(record => {
          const row = document.createElement('p');
          row.textContent = name(record) + ' · ' + describe(record);
          return row;
        });
        dashboard.replaceChildren(...(rows.length ? rows : ['No upcoming appointments.']));
      }).catch(() => { dashboard.textContent = 'Appointments could not load. Open Appointments to retry.'; });
      return start.apply(this, args);
    };
  }
  if (!form) return;

  const byId = id => document.getElementById(id);
  const fields = byId('appointment-fields');
  const status = byId('appointment-status');
  const editor = byId('appointment-editor');
  const add = byId('appointment-add');
  const cancel = byId('appointment-cancel');
  const field = key => form.elements.namedItem(key);
  const keys = ['contact', 'organization', 'person', 'phone', 'email', 'location', 'date', 'time'];
  const sides = ['front', 'back'];
  let records = [];
  let googleEvents = [];
  let connectedCalendars;
  let draft = null;
  let uploaded = {};
  let ocrScript;

  function element(tag, label) {
    const node = document.createElement(tag);
    node.textContent = label;
    return node;
  }

  function button(label, action) {
    const node = element('button', label);
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  }

  function openEditor(record = null) {
    form.reset();
    draft = record;
    uploaded = {};
    byId('appointment-editor-title').textContent = record ? 'Edit appointment' : 'New appointment';
    editor.hidden = false;
    add.setAttribute('aria-expanded', 'true');
    status.textContent = '';
    for (const key of keys) field(key).value = record?.[key] || '';
    field('checklist').value = record?.checklist?.join('\n') || '';
    field('contact').focus();
  }

  function closeEditor() {
    editor.hidden = true;
    add.setAttribute('aria-expanded', 'false');
    draft = null;
    uploaded = {};
    add.focus();
  }

  function calendar(record) {
    const escape = value => value.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');
    const start = record.date.replaceAll('-', '') + 'T' + record.time.replace(':', '') + '00';
    const alarm = offset => ['BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Appointment reminder',
      'TRIGGER:' + offset, 'END:VALARM'];
    const lines = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//TisZod//Appointments//EN',
      'BEGIN:VTIMEZONE', 'TZID:America/New_York',
      'BEGIN:DAYLIGHT', 'DTSTART:20070311T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU',
      'TZOFFSETFROM:-0500', 'TZOFFSETTO:-0400', 'END:DAYLIGHT',
      'BEGIN:STANDARD', 'DTSTART:20071104T020000', 'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU',
      'TZOFFSETFROM:-0400', 'TZOFFSETTO:-0500', 'END:STANDARD', 'END:VTIMEZONE',
      'BEGIN:VEVENT', 'UID:' + record.id + '@tiszod', 'DTSTAMP:' + new Date().toISOString().replace(/[-:]|\.\d{3}/g, ''),
      'DTSTART;TZID=America/New_York:' + start, 'DURATION:PT30M', 'SUMMARY:' + escape(name(record)),
      'LOCATION:' + escape(record.location), ...calendarReminderOffsets.flatMap(alarm), 'END:VEVENT', 'END:VCALENDAR', ''
    ];
    const file = new File([lines.join('\r\n')], 'Appointment.ics', {type: 'text/calendar'});
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  function recordCard(record) {
    const card = element('article', '');
    card.className = 'appointment-record';
    card.append(element('h3', name(record)), element('p', describe(record)));
    const details = [record.person && 'For ' + record.person, record.location].filter(Boolean);
    if (details.length) card.append(element('p', details.join(' · ')));
    if (record.checklist?.length) {
      const list = element('ul', '');
      list.append(...record.checklist.map(item => element('li', item)));
      card.append(list);
    }
    const actions = element('div', '');
    actions.className = 'appointment-actions';
    for (const [label, href] of [
      ['Call', record.phone && 'tel:' + record.phone.replace(/[^+\d]/g, '')],
      ['Email', record.email && 'mailto:' + encodeURIComponent(record.email)],
      ['Open location link', /^https?:\/\//i.test(record.location) && record.location]
    ]) {
      if (!href) continue;
      const link = element('a', label);
      link.href = href;
      actions.append(link);
    }
    if (record.time) actions.append(button('Add to calendar', () => calendar(record)));
    actions.append(button('Edit', () => {
      if (fields.disabled) return;
      openEditor(record);
    }));
    for (const [side, label] of [['front', 'Appointment card'], ['back', 'Contact card']]) {
      if (!record.photos?.[side]) continue;
      actions.append(button('View ' + label.toLowerCase(), async event => {
        const trigger = event.currentTarget;
        trigger.disabled = true;
        try {
          const url = await thPhotoObjectUrl(record.photos[side]);
          const photo = new Image();
          photo.alt = label;
          photo.onload = photo.onerror = () => URL.revokeObjectURL(url);
          photo.src = url;
          card.append(photo);
          trigger.remove();
        } catch (error) {
          trigger.disabled = false;
          status.textContent = error.message;
        }
      }));
    }
    card.append(actions);
    return card;
  }

  function externalCard(event) {
    const card = element('article', '');
    card.className = 'appointment-record';
    const date = event.start.length === 10
      ? dayLabel.format(new Date(event.start + 'T00:00:00Z')) + ' · All day'
      : describe({date: event.when.slice(0, 10), time: event.when.slice(11, 16)});
    card.append(element('h3', event.title), element('p', date), element('p', event.calendar || 'Google Calendar'));
    return card;
  }

  function render() {
    const now = dateKey.format(new Date());
    const portalIds = new Set(records.map(record => record.id));
    const external = new Map();
    for (const event of googleEvents) {
      if (portalIds.has(event.portalId)) continue;
      const key = event.id + ':' + event.start;
      const sortTime = event.start.length === 10 ? event.start : dateKey.format(new Date(event.start));
      external.set(key, {...event, when: sortTime});
    }
    const agenda = [
      ...records.map(record => ({when: when(record), card: () => recordCard(record)})),
      ...[...external.values()].map(event => ({
        when: event.start.length === 10 ? event.when + ' 23:59' : event.when,
        card: () => externalCard(event)
      }))
    ].sort((a, b) => a.when.localeCompare(b.when));
    const upcoming = agenda.filter(entry => entry.when >= now);
    const past = agenda.filter(entry => entry.when < now).reverse();
    byId('appointment-upcoming').replaceChildren(...(upcoming.length ? upcoming.map(entry => entry.card()) : ['No upcoming appointments.']));
    byId('appointment-past').replaceChildren(...(past.length ? past.map(entry => entry.card()) : ['No past appointments.']));
    const names = new Set(records.map(record => record.contact));
    byId('appointment-contacts').replaceChildren(...[...names].sort().map(contact => {
      const option = element('option', '');
      option.value = contact;
      return option;
    }));
  }

  async function upload(photo, id, side) {
    if (!/^image\/[\w.+-]+$/.test(photo.type) || photo.size > 12 * 1024 * 1024) {
      throw new Error('Choose a card photo under 12 MB.');
    }
    const boundary = 'appointment-' + crypto.randomUUID();
    const metadata = JSON.stringify({name: 'Appointment ' + id + ' ' + side, mimeType: photo.type});
    const body = new Blob([
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`,
      `--${boundary}\r\nContent-Type: ${photo.type}\r\n\r\n`, photo, `\r\n--${boundary}--`
    ], {type: 'multipart/related; boundary=' + boundary});
    const response = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', {
      method: 'POST', headers: {Authorization: 'Bearer ' + thToken}, body
    });
    if (!response.ok) throw new Error('Google Drive could not save the card photo (' + response.status + ').');
    return (await response.json()).id;
  }

  function loadOcr() {
    if (window.Tesseract) return Promise.resolve();
    return ocrScript ||= new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.min.js';
      script.onload = resolve;
      script.onerror = () => {
        ocrScript = null;
        script.remove();
        reject(new Error('Photo reading could not load. You can fill out the appointment manually.'));
      };
      document.head.append(script);
    });
  }

  function suggest(front, back) {
    const email = back.match(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/i)?.[0];
    const phone = back.match(/\b\d{3}[-. ]\d{3}[-. ]\d{4}\b/)?.[0];
    const fromEmail = email?.split('@')[0].split(/[._]/).filter(Boolean)
      .map(part => part[0].toUpperCase() + part.slice(1)).join(' ');
    const contact = fromEmail?.includes(' ') ? fromEmail : front.match(/name\s*:?\s*([^\n]+)/i)?.[1];
    const date = front.match(/\b(\d{1,2})\s*[/-]\s*(\d{1,2})(?:\s*[/-]\s*(20\d{2}))?\b/);
    const time = front.match(/\b(1[0-2]|0?[1-9])\s*[:.]\s*([0-5]\d)\s*([ap])\.?\s*m\.?/i);
    const set = (key, value) => { if (value && !field(key).value) field(key).value = value.trim(); };
    const pad = value => String(value).padStart(2, '0');
    set('contact', contact);
    set('email', email);
    set('phone', phone);
    if (date) {
      const today = dateKey.format(new Date()).slice(0, 10);
      let year = Number(date[3] || today.slice(0, 4));
      const suffix = '-' + pad(date[1]) + '-' + pad(date[2]);
      if (!date[3] && year + suffix < today) year += 1;
      set('date', year + suffix);
    }
    if (time) set('time', pad(Number(time[1]) % 12 + (time[3].toLowerCase() === 'p' ? 12 : 0)) + ':' + time[2]);
    field('reviewed').checked = false;
  }

  async function scan() {
    const photos = sides.map(side => field(side).files[0]);
    if (!photos.some(Boolean)) {
      status.textContent = 'Choose a photo of either card to scan.';
      return;
    }
    fields.disabled = true;
    add.disabled = true;
    status.textContent = 'Reading your card photos…';
    let worker;
    try {
      await loadOcr();
      worker = await Tesseract.createWorker('eng');
      const readings = [];
      for (const photo of photos) {
        readings.push(photo ? (await worker.recognize(photo)).data.text : '');
      }
      suggest(...readings);
      status.textContent = 'Review the suggested details and fill in anything the scan missed.';
    } catch (error) {
      status.textContent = error.message + ' You can enter the details manually.';
    } finally {
      fields.disabled = false;
      add.disabled = false;
      await worker?.terminate().catch(() => {});
    }
  }

  byId('appointment-scan').onclick = scan;
  add.onclick = () => {
    if (editor.hidden) openEditor();
    else field('contact').focus();
  };
  cancel.onclick = () => {
    closeEditor();
    status.textContent = '';
  };
  for (const key of ['date', 'time']) {
    field(key).addEventListener('input', () => { field('reviewed').checked = false; });
  }
  for (const side of sides) {
    field(side).addEventListener('change', () => { delete uploaded[side]; });
  }

  field('contact').addEventListener('change', () => {
    const previous = [...records].reverse().find(record => record.contact === field('contact').value);
    if (!previous) return;
    for (const key of ['organization', 'phone', 'email']) {
      if (!field(key).value) field(key).value = previous[key] || '';
    }
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (fields.disabled) return;
    const values = Object.fromEntries(keys.map(key => [key, field(key).value.trim()]));
    if (!values.contact) {
      status.textContent = 'Enter a contact name.';
      return;
    }
    if (!values.time && values.date >= dateKey.format(new Date()).slice(0, 10)) {
      status.textContent = 'Enter a time for today’s or an upcoming appointment.';
      field('time').focus();
      return;
    }
    const record = {
      ...values, id: draft?.id || crypto.randomUUID(), photos: {...draft?.photos},
      checklist: field('checklist').value.split('\n').map(item => item.trim()).filter(Boolean)
    };
    draft = {...draft, id: record.id};
    fields.disabled = true;
    add.disabled = true;
    status.textContent = 'Saving appointment…';
    try {
      if (!thAuthorized()) throw new Error('Sign in again to save your appointment.');
      for (const side of sides) {
        const photo = field(side).files[0];
        if (photo) record.photos[side] = uploaded[side] ||= await upload(photo, record.id, side);
      }
      await thSaved.save(section, [[record.id, record]]);
      records = [...records.filter(saved => saved.id !== record.id), record]
        .sort((first, second) => when(first).localeCompare(when(second)));
      render();
      add.disabled = false;
      closeEditor();
      status.textContent = when(record) >= dateKey.format(new Date())
        ? 'Appointment saved. Use Add to calendar to set your reminders.'
        : 'Saved under Past appointments.';
      if (record.time) connectedCalendars?.offer({record, title: name(record), reminders: calendarReminderMinutes});
    } catch (error) {
      status.textContent = error.message;
    } finally {
      fields.disabled = false;
      add.disabled = false;
    }
  });

  window.thStart = async () => {
    try {
      records = await load();
      render();
      status.textContent = '';
      fields.disabled = false;
      add.disabled = false;
      if (!connectedCalendars) {
        try {
          connectedCalendars = appointmentCalendars.mount({
            refresh(events) {
              googleEvents = events;
              render();
            },
            status
          });
        } catch (error) {
          byId('appointment-calendar-status').textContent = 'Google Calendar controls could not load. Reload to retry.';
          byId('appointment-calendar-connect').querySelector('button').disabled = true;
          byId('appointment-calendar-refresh').disabled = true;
          console.warn('Calendar controls failed to start:', error);
        }
      }
    } catch (error) {
      byId('appointment-upcoming').textContent = 'Appointments could not load. ' + error.message;
      if (error.status === 401) throw error;
    }
  };
})();
