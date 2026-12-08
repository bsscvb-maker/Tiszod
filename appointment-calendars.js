/* Calendar grants are kept in memory and separate from the workbook session. */
const appointmentCalendars = (() => {
  const readScope = 'https://www.googleapis.com/auth/calendar.readonly';
  const writeScope = 'https://www.googleapis.com/auth/calendar.events.owned';
  const identityScope = 'https://www.googleapis.com/auth/userinfo.email';
  const api = 'https://www.googleapis.com/calendar/v3';
  const connections = new Map();

  async function request(url, token, options = {}) {
    const response = await fetch(url, {
      ...options,
      headers: {Authorization: 'Bearer ' + token, ...options.headers}
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      const error = new Error(body.error?.message || 'Google Calendar returned HTTP ' + response.status);
      error.status = response.status;
      throw error;
    }
    return response.json();
  }

  function authorize(email, scope) {
    return new Promise((resolve, reject) => {
      const client = google.accounts.oauth2.initTokenClient({
        client_id: TH_CLIENT_ID,
        scope: scope + ' ' + identityScope,
        include_granted_scopes: false,
        login_hint: email,
        callback: async response => {
          try {
            if (!response.access_token || !response.scope?.split(' ').includes(scope)) {
              throw new Error('Google Calendar access was not granted.');
            }
            const profile = await request('https://www.googleapis.com/oauth2/v2/userinfo', response.access_token);
            if (profile.email?.toLowerCase() !== email) {
              throw new Error('Google signed in with a different account. Select ' + email + ' and try again.');
            }
            resolve({token: response.access_token, expires: Date.now() + Number(response.expires_in || 3600) * 1000});
          } catch (error) {
            reject(error);
          }
        },
        error_callback: () => reject(new Error('Google sign-in was closed or blocked. Try Connect again.'))
      });
      client.requestAccessToken({prompt: 'select_account'});
    });
  }

  async function allPages(path, token, parameters = {}) {
    const items = [];
    const query = new URLSearchParams(parameters);
    do {
      const page = await request(api + path + '?' + query, token);
      items.push(...(page.items || []));
      if (!page.nextPageToken) return items;
      query.set('pageToken', page.nextPageToken);
    } while (true);
  }

  async function fetchEvents(grant) {
    const now = new Date();
    const calendars = await allPages('/users/me/calendarList', grant.token, {minAccessRole: 'reader'});
    const results = await Promise.all(calendars.filter(calendar => calendar.primary || calendar.selected).map(async calendar => {
      const events = await allPages('/calendars/' + encodeURIComponent(calendar.id) + '/events', grant.token, {
        timeMin: new Date(now.getTime() - 180 * 86400000).toISOString(),
        timeMax: new Date(now.getTime() + 365 * 86400000).toISOString(),
        singleEvents: 'true',
        maxResults: '250'
      });
      return events.filter(event => event.start && event.status !== 'cancelled').map(event => ({
        id: event.iCalUID || event.id,
        portalId: event.extendedProperties?.private?.tiszodAppointment,
        start: event.start.dateTime || event.start.date,
        title: event.summary || 'Busy',
        calendar: calendar.summaryOverride || calendar.summary
      }));
    }));
    return results.flat();
  }

  function mount({refresh, status}) {
    const form = document.getElementById('appointment-calendar-connect');
    const list = document.getElementById('appointment-calendar-sources');
    const report = document.getElementById('appointment-calendar-status');
    const dialog = document.getElementById('appointment-calendar-share');
    const output = () => refresh([...connections.values()].flatMap(connection => connection.events || []));
    let pending = null;

    function renderSources() {
      list.replaceChildren();
      for (const [email, connection] of connections) {
        const row = document.createElement('li');
        row.textContent = (connection.ram ? 'RAM HD · ' : '') + email + ' ';
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = 'Disconnect';
        remove.addEventListener('click', () => {
          connections.delete(email);
          renderSources();
          output();
        });
        row.append(remove);
        list.append(row);
      }
    }

    form.addEventListener('submit', async event => {
      event.preventDefault();
      const email = form.elements.email.value.trim().toLowerCase();
      const ram = form.elements.ram.checked;
      const submit = form.querySelector('button');
      submit.disabled = true;
      report.textContent = 'Waiting for Google Calendar approval…';
      try {
        const grant = await authorize(email, readScope);
        const events = await fetchEvents(grant);
        if (ram) for (const connection of connections.values()) connection.ram = false;
        connections.set(email, {grant, events, ram});
        renderSources();
        output();
        report.textContent = 'Calendars connected for this tab.';
        form.reset();
      } catch (error) {
        report.textContent = error.message;
      } finally {
        submit.disabled = false;
      }
    });

    const reload = document.getElementById('appointment-calendar-refresh');
    reload.addEventListener('click', async () => {
      reload.disabled = true;
      const failures = [];
      try {
        await Promise.all([...connections].map(async ([email, connection]) => {
          try {
            if (connection.grant.expires <= Date.now()) throw new Error('Reconnect to refresh.');
            connection.events = await fetchEvents(connection.grant);
          } catch (error) {
            failures.push(email + ': ' + error.message);
          }
        }));
        output();
        report.textContent = failures.join(' ') || (connections.size ? 'Calendars refreshed.' : 'Connect a Google account first.');
      } finally {
        reload.disabled = false;
      }
    });

    dialog.addEventListener('close', () => { pending = null; });
    document.getElementById('appointment-calendar-send').addEventListener('click', async event => {
      const entry = pending;
      if (!entry) return;
      const target = [...connections].find(([, connection]) => connection.ram);
      if (!target) {
        status.textContent = 'Saved in TisZod. Connect the RAM HD account to copy appointments there.';
        dialog.close();
        return;
      }
      const [email, connection] = target;
      const button = event.currentTarget;
      button.disabled = true;
      try {
        const grant = connection.write?.expires > Date.now()
          ? connection.write
          : await authorize(email, writeScope);
        connection.write = grant;
        await writeEvent(entry, grant.token);
        status.textContent = 'Appointment saved in TisZod and RAM HD.';
        dialog.close();
        if (connection.grant.expires > Date.now()) {
          connection.events = await fetchEvents(connection.grant).catch(() => connection.events);
          output();
        }
      } catch (error) {
        status.textContent = 'Appointment saved in TisZod. RAM HD: ' + error.message;
        dialog.close();
      } finally {
        button.disabled = false;
      }
    });

    return {
      offer(entry) {
        const target = [...connections].find(([, connection]) => connection.ram);
        if (!target) return;
        document.getElementById('appointment-calendar-destination').textContent =
          'Share the appointment title and time with ' + target[0] + '.';
        pending = entry;
        dialog.showModal();
      }
    };
  }

  async function writeEvent({record, title, reminders}, token) {
    const id = record.id.replaceAll('-', '');
    const timeZone = 'America/New_York';
    const local = record.date + 'T' + record.time + ':00';
    // Calculate a wall-clock end time, then let Google resolve Eastern offsets.
    const end = new Date(Date.parse(local + 'Z') + 30 * 60000).toISOString().slice(0, 19);
    const calendarUrl = api + '/calendars/primary/events';
    const payload = {
      summary: title,
      start: {dateTime: local, timeZone},
      end: {dateTime: end, timeZone},
      reminders: {useDefault: false, overrides: reminders.map(minutes => ({method: 'popup', minutes}))},
      extendedProperties: {private: {tiszodAppointment: record.id}}
    };
    const headers = {'Content-Type': 'application/json'};
    try {
      await request(calendarUrl, token, {method: 'POST', headers, body: JSON.stringify({id, ...payload})});
    } catch (error) {
      if (error.status !== 409) throw error;
      await request(calendarUrl + '/' + encodeURIComponent(id), token, {
        method: 'PATCH', headers, body: JSON.stringify(payload)
      });
    }
  }

  return {mount};
})();
