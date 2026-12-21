(() => {
  const metricStatus = window.thMedicalMetricStatus;
  const dashboard = document.getElementById('medical-dashboard');
  const panel = document.getElementById('medical-apple-health');
  const scannerSlot = panel.querySelector('.medical-apple-scanner');
  const status = panel.querySelector('[role="status"]');
  const dialog = panel.querySelector('.medical-apple-dialog');
  const link = dashboard.querySelector('a[href="#medical-apple-health"]');
  const syncControls = document.getElementById('medical-apple-sync');
  const syncStatus = syncControls.querySelector('[role="status"]');
  const syncButton = syncControls.querySelector('button');
  const connection = document.getElementById('th-connection');
  const mobile = matchMedia('(max-width: 700px)');
  const easternClock = new Intl.DateTimeFormat('sv-SE', {
    timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'
  });
  const groups = [
    ['Heart & Lungs', /Heart|Oxygen|Respiratory|VO2|BloodPressure|ECG|Electrocardiogram|Atrial/i],
    ['Body Composition', /BodyMass|BodyFat|Height|LeanBody|BodyWater|BoneMass|Waist|BodyTemperature/i],
    ['Sleep', /Sleep|WristTemperature/i],
    ['Daily Movement', /Step|Distance|ActiveEnergy|BasalEnergy|Exercise|Stand|Move|Walking|Running|Stair|Cycling|Swimming|Mobility|Flights|Wheelchair|PhysicalEffort/i],
    ['Nutrition & Hydration', /Dietary|Nutrition|WaterIntake/i],
    ['Wellness & Environment', /./]
  ];
  const categoryStyles = ['heart','body','sleep','activity','nutrition','workouts'];
  const highlights = [
    ['HeartRate','RestingHeartRate','OxygenSaturation','HeartRateVariabilitySDNN','RespiratoryRate','VO2Max','Electrocardiogram','WalkingHeartRateAverage'],
    ['Height','BodyMass','BodyMassIndex','BodyFatPercentage','Muscle','BodyWaterPercentage','BoneMass'],
    ['SleepAnalysis','AppleSleepingWristTemperature','AppleSleepDurationGoal'],
    ['StepCount','DistanceWalkingRunning','ActiveEnergyBurned','AppleExerciseTime','FlightsClimbed','WalkingSpeed','WalkingStepLength','WalkingSteadiness','AppleWalkingSteadiness'],
    ['DietaryWater','DietaryEnergyConsumed','DietaryProtein','DietaryCarbohydrates','DietaryFatTotal','DietaryFiber']
  ];
  const knownLabels = {
    HeartRate:'Heart Rate', RestingHeartRate:'Resting Heart Rate', OxygenSaturation:'Blood Oxygen',
    HeartRateVariabilitySDNN:'Heart Rate Variability (SDNN)', DietaryWater:'Water Intake',
    AppleSleepingWristTemperature:'Sleeping Wrist Temperature', BodyTemperature:'Body Temperature',
    BodyWaterPercentage:'Body-Water Percentage', BodyMass:'Weight', BodyMassIndex:'BMI'
  };
  let readPrivate, privateRead, scanner, scannerHome, savedVitals = [], scaleReadings = [], savedVitalHistory = [];
  let imported = null, error = false, showLatestVitals;
  const comparisonHistory = new Map();
  const make = (tag, text) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    return node;
  };
  const parseDate = date => new Date(String(date ?? '').replace(
    /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) ([+-]\d{2})(\d{2})$/, '$1T$2$3:$4'
  ));
  const displayDate = (date, compact = false) => {
    if (!date) return 'Date unavailable';
    const parsed = parseDate(date);
    if (!Number.isFinite(parsed.getTime())) return String(date);
    const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(date);
    return new Intl.DateTimeFormat('en-US', dateOnly
      ? {dateStyle:'medium',timeZone:'UTC'}
      : {dateStyle:'medium',...(compact ? {} : {timeStyle:'short'}),timeZone:'America/New_York'}).format(parsed);
  };
  const exportTypes = {
    blood_oxygen: 'OxygenSaturation',
    oxygen_saturation: 'OxygenSaturation',
    heart_rate_variability: 'HeartRateVariabilitySDNN',
    heart_rate_variability_sdnn: 'HeartRateVariabilitySDNN',
    weight_body_mass: 'BodyMass',
    walking_running_distance: 'DistanceWalkingRunning'
  };
  const metricType = name => exportTypes[name] || name.split('_').map(word => word[0]?.toUpperCase() + word.slice(1)).join('');
  function summarize(exports) {
    const latest = new Map();
    const history = new Map();
    for (const file of exports) {
      if (!Array.isArray(file?.data?.metrics)) throw Error('Unrecognized Health Auto Export metrics file.');
      for (const metric of file.data.metrics) {
        if (typeof metric?.name !== 'string' || !Array.isArray(metric.data)) continue;
        const type = metricType(metric.name);
        for (const sample of metric.data) {
          const date = sample?.date || sample?.start;
          const time = Date.parse(String(date).replace(/(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) ([+-]\d{2})(\d{2})/, '$1T$2$3:$4'));
          if (!Number.isFinite(time)) continue;
          const pressure = Number.isFinite(sample.systolic) && Number.isFinite(sample.diastolic);
          const amount = sample.qty ?? sample.Avg ?? sample.totalSleep;
          const value = pressure ? sample.systolic + '/' + sample.diastolic : sample.value ?? amount;
          const details = [
            ['Duration', sample.value != null ? sample.qty : undefined, metric.units],
            ['Minimum', sample.Min, metric.units],
            ['Maximum', sample.Max, metric.units],
            ['Meal timing', sample.mealTime],
            ['Food', sample.foodType]
          ].filter(([, detail]) => detail != null).map(([label, value, unit]) => ({label, value, unit}));
          if (value == null) {
            for (const [label, count] of Object.entries(sample)) {
              if (Number.isFinite(count)) details.push({label, value: count, unit: metric.units});
            }
            if (!details.length) continue;
          }
          const entry = {type, date, time, value, details, source: sample.source || 'Apple Health',
            unit: sample.value == null ? metric.units : '',
            kind: type === 'SleepAnalysis' && sample.value != null ? 'Sleep segment' : 'Latest sample'};
          if (Number.isFinite(metricStatus.valueOf(entry))) {
            const {details, ...reading} = entry;
            history.set(JSON.stringify([type,time,entry.source,entry.unit,entry.kind]), reading);
          }
          if (time > (latest.get(type)?.time ?? -Infinity)) latest.set(type, entry);
        }
      }
    }
    return {metrics: [...latest.values()], history: [...history.values()], exportCount: exports.length};
  }
  const shortType = metricStatus.typeOf;
  function latestVitals(metrics) {
    const latest = new Map();
    for (const entry of [...savedVitals, ...(metrics || [])]) {
      const type = shortType(entry.type);
      if (!highlights[0].slice(0,4).includes(type)) continue;
      const time = parseDate(entry.date).getTime();
      const value = metricStatus.valueOf(entry);
      if (!Number.isFinite(time) || !Number.isFinite(value) || value <= 0 ||
          (type === 'OxygenSaturation' && value > 100) || time < (latest.get(type)?.time ?? -Infinity)) continue;
      latest.set(type, {...entry, type, value, time, date:new Date(time).toISOString()});
    }
    return latest;
  }
  function indexHistory(result) {
    comparisonHistory.clear();
    for (const row of [...(result?.history || []), ...(result?.savedReadings || []), ...(result?.metrics || []), ...savedVitalHistory]) {
      const type = shortType(row.type);
      const time = row.time ?? +parseDate(row.date);
      if (!Number.isFinite(time) || !Number.isFinite(metricStatus.valueOf(row))) continue;
      if (!comparisonHistory.has(type)) comparisonHistory.set(type,new Map());
      const entries = comparisonHistory.get(type);
      const key = JSON.stringify([time,row.source,row.unit,row.kind]);
      if (!entries.has(key)) entries.set(key,{...row,time});
    }
  }
  function readingStatus(entry) {
    const history = comparisonHistory.get(shortType(entry.type));
    return metricStatus.compare({...entry,time:entry.time ?? +parseDate(entry.date)},history?.values());
  }
  const words = text => String(text ?? '').replace(/^HK(?:CategoryValue|WorkoutActivityType)/, '')
    .replace(/([a-z0-9])([A-Z])/g,'$1 $2').replace(/([A-Z])([A-Z][a-z])/g,'$1 $2');
  function hasValue(value) {
    return typeof value === 'number' ? Number.isFinite(value)
      : typeof value === 'string' && !/^(?:not applicable|not recorded|not available|recorded event|unknown|n\/?a|[-—])?$/i.test(words(value).trim());
  }
  const metricDetail = entry => entry.details?.find(detail => hasValue(detail.value) &&
    (Number.isFinite(detail.value) || (detail.unit && Number.isFinite(Number(detail.value)))));
  const hasReading = entry => {
    const label = [entry.type,entry.label].filter(Boolean).map(words).join(' ');
    if (/audio.*(?:exposure event|limit|notification)/i.test(label)) return false;
    if (/\b(?:food|route|event)\b/i.test(label)) {
      return Boolean(metricDetail(entry)) || (hasValue(entry.value) && Number.isFinite(Number(entry.value)));
    }
    return hasValue(entry.value) || Boolean(metricDetail(entry));
  };
  const workoutMetric = entry => /stat|metric|summary/i.test(entry.kind || '') ||
    /[·:].*\((?:sum|average|min|max|count)\)/i.test(entry.label || '');
  function tile(entry, compact = false) {
    const card = make('article');
    card.className = 'medical-apple-reading';
    const type = shortType(entry.type);
    const detail = compact && !hasValue(entry.value) ? metricDetail(entry) : null;
    const oxygen = type === 'OxygenSaturation';
    const value = words(detail?.value ?? (oxygen ? metricStatus.valueOf(entry) : entry.value)).replace(/^Sleep Analysis /,'');
    const unit = oxygen ? '%' : /^(Resting)?HeartRate$/.test(type) && entry.unit === 'count/min' ? 'bpm' : (detail?.unit ?? entry.unit);
    const number = Number(value);
    const display = compact && value && Number.isFinite(number)
      ? number.toLocaleString('en-US',{maximumFractionDigits:2}) : value;
    const amount = display ? display + (unit && unit !== 'count' ? (unit === '%' ? '%' : ' ' + unit) : '') : 'Recorded event';
    const label = knownLabels[type] || entry.label || words(type);
    const context = entry.kind === 'Daily total' ? ' · Daily total'
      : type === 'StepCount' ? ' · Latest sample' : '';
    card.append(make('h4', label + (compact ? context : '')), make('strong', detail ? detail.label + ' · ' + amount : amount));
    if (compact) {
      card.append(metricStatus.badge(entry.status || readingStatus(entry)));
      if (entry.date) card.append(make('time',displayDate(entry.date,true)));
      if (entry.source) card.append(make('small',entry.source));
    }
    if (!compact) card.append(make('time',displayDate(entry.date)),
      make('small', [entry.kind, entry.source].filter(Boolean).join(' · ')));
    if (!compact && Array.isArray(entry.details) && entry.details.length) {
      const list = make('dl');
      for (const detail of entry.details) {
        list.append(make('dt', detail.label),make('dd', String(detail.value) + (detail.unit ? ' ' + detail.unit : '')));
      }
      card.append(list);
    }
    return card;
  }
  const byLabel = (a,b) => String(a.label || a.type).localeCompare(String(b.label || b.type));
  function openRecords(index, entries, title = groups[index][0] + ' readings', order = byLabel) {
    dialog.dataset.category = categoryStyles[index];
    dialog.querySelector('h3').textContent = title;
    const intro = dialog.querySelector('.medical-apple-detail-intro');
    intro.hidden = index !== 3;
    intro.textContent = index === 3
      ? 'Steps, distance, and exercise minutes describe activity. Walking speed, step length, and stair measurements describe how you move.'
      : '';
    dialog.querySelector('.medical-apple-reading-grid').replaceChildren(
      ...entries.slice().sort(order).map(entry => tile(entry))
    );
    dialog.showModal();
  }
  function overviewHeading(title, entries, additional, action) {
    const heading = make('div');
    heading.className = 'medical-apple-overview-heading';
    heading.append(make('h3',title));
    const latest = entries.reduce((last,entry) => Math.max(last,+parseDate(entry.date) || -Infinity),-Infinity);
    if (Number.isFinite(latest)) {
      const timestamp = make('time','Latest '+displayDate(new Date(latest).toISOString()));
      timestamp.dateTime = new Date(latest).toISOString();
      timestamp.title = 'Latest recorded reading';
      heading.append(timestamp);
    }
    if (action) {
      const button = make('button','Details - ' + additional + ' of ' + entries.length);
      button.type = 'button';
      button.className = 'medical-apple-more';
      button.setAttribute('aria-label', title + ' details, ' + additional + ' additional of ' + entries.length + ' records');
      button.addEventListener('click',action);
      heading.append(button);
    }
    return heading;
  }
  function render() {
    const rows = Array.isArray(imported?.metrics) ? imported.metrics : [];
    status.hidden = Boolean(imported) && !error;
    status.textContent = error ? 'Could not load the private export. Reopen Apple Health to retry.'
      : imported ? ''
      : privateRead ? 'Loading private Apple Health export…' : 'No private Apple Health export has been imported yet.';
    const workoutRows = rows.filter(row => /^Workout/i.test(row.kind || ''));
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 365);
    const recent = workoutRows.map(row => ({row, time: +parseDate(row.date)}))
      .filter(({time}) => time >= +cutoff && time <= Date.now())
      .sort((a,b) => b.time - a.time).map(({row}) => row);
    const sessions = recent.filter(row => !workoutMetric(row));
    const workoutReadings = recent.filter(row => workoutMetric(row) && hasReading(row));
    const visibleWorkouts = sessions.slice(0,4);
    const visibleReadings = workoutReadings.slice(0,6);
    const workoutPanel = make('section');
    workoutPanel.className = 'medical-apple-overview';
    workoutPanel.dataset.category = 'workouts';
    workoutPanel.append(overviewHeading('Recent Workouts',recent,recent.length - visibleWorkouts.length - visibleReadings.length,recent.length
      ? () => openRecords(5,recent,'Recent Workouts', (a,b) => parseDate(b.date) - parseDate(a.date))
      : null));
    const workouts = make('div');
    workouts.className = 'medical-apple-workout-list';
    for (const row of visibleWorkouts) {
      const item = make('article');
      const duration = row.details?.find(detail => /^duration$/i.test(detail.label));
      const description = duration ? [duration.value,duration.unit].filter(Boolean).join(' ')
        : [row.value,row.unit].filter(value => value != null && value !== '').join(' ');
      item.append(make('strong',row.label || words(shortType(row.type))),make('time',displayDate(row.date,true)));
      if (description) {
        const value = description.replace(/^(-?\d+\.\d+)(?=\s|$)/, number => Number(number).toLocaleString('en-US',{maximumFractionDigits:2}));
        item.append(make('span',value));
      }
      workouts.append(item);
    }
    if (visibleWorkouts.length) workoutPanel.append(workouts);
    if (visibleReadings.length) {
      workoutPanel.append(make('h4','Workout Measurements'));
      const readings = make('div');
      readings.className = 'medical-apple-summary-grid';
      for (const row of visibleReadings) {
        const card = tile(row,true);
        readings.append(card);
      }
      workoutPanel.append(readings);
    }
    if (!visibleWorkouts.length && !visibleReadings.length) workoutPanel.append(make('p',
      imported ? 'No workout records in the past 365 days.' : 'Workout records will appear here when available.'));
    panel.querySelector('.medical-apple-workouts').replaceChildren(workoutPanel);
    const categories = groups.map(([name]) => ({name,entries:[]}));
    for (const row of rows) {
      const type = shortType(row.type);
      if (/^Workout/i.test(row.kind || '') || !hasReading(row)) continue;
      const index = groups.findIndex(([,pattern]) => pattern.test(type));
      categories[index < 0 ? 5 : index].entries.push(row);
    }
    const vitals = latestVitals(rows);
    function overview(index) {
      const section = make('section');
      section.className = 'medical-apple-overview';
      section.dataset.category = categoryStyles[index];
      const grid = make('div');
      grid.className = 'medical-apple-summary-grid';
      const entries = (highlights[index] || []).flatMap(type => {
        const matches = categories[index].entries.filter(entry => shortType(entry.type) === type ||
          (type === 'Electrocardiogram' && /electrocardiogram|\bECG\b/i.test(entry.label || entry.type)));
        const row = vitals.get(type) || scaleReadings.find(entry => entry.type === type)
          || matches.find(entry => entry.kind === 'Daily total')
          || matches[0] || savedVitals.find(entry => entry.type === type);
        return row && hasReading(row) ? [row] : [];
      });
      const shown = new Set(entries.map(entry => shortType(entry.type)));
      if (shown.has('OxygenSaturation')) shown.add('BloodOxygenSaturation');
      for (const entry of categories[index].entries) {
        const type = shortType(entry.type);
        if (index !== 5 && shown.has(type)) continue;
        entries.push(entry);
        shown.add(type);
      }
      const visible = index === 5 ? entries : entries.slice(0, index === 2 ? 6 : 8);
      grid.append(...visible.map(entry => tile(entry,true)));
      if (!entries.length) grid.append(make('p','No readings available.'));
      const records = categories[index].entries;
      const visibleTypes = new Set(visible.map(entry => shortType(entry.type)));
      const extra = records.filter(entry => !visibleTypes.has(shortType(entry.type)));
      section.append(overviewHeading(groups[index][0],records,extra.length,records.length
        ? () => openRecords(index, extra.length ? extra : records)
        : null), grid);
      return section;
    }
    const other = categories[5].entries.length ? [overview(5)] : [];
    panel.querySelector('.medical-apple-left').replaceChildren(overview(0),overview(3),...other);
    panel.querySelector('.medical-apple-right').replaceChildren(overview(1),overview(2),overview(4));
  }
  let loaded = false;
  let lastChecked, lastAutoDay, lastAutoCheck = 0;
  function updateSyncControls() {
    syncButton.disabled = !readPrivate || Boolean(privateRead);
    const exportTime = imported?.exportModifiedTime;
    const stamp = lastChecked
      ? (exportTime && !error ? 'Last sync: ' : 'Last checked: ') + displayDate(lastChecked) + ' ET'
      : 'Last checked: unavailable';
    syncStatus.textContent = privateRead ? 'Checking Drive…' : error ? stamp + ' · Sync failed'
      : imported?.linkedFileOnly ? stamp + ' · Linked file only'
      : imported && !exportTime ? stamp + ' · Saved snapshot' : stamp;
    syncStatus.title = exportTime ? 'Latest daily export in Drive: ' + displayDate(exportTime) + ' ET' : '';
  }
  const signedIn=()=>typeof thAuthorized==='function'&&thAuthorized();
  function sync() {
    if (!readPrivate || privateRead || !signedIn()) return;
    const reader=readPrivate,token=thToken;
    error = false;
    privateRead = Promise.resolve().then(reader).then(result => {
      if(!signedIn()||thToken!==token||reader!==readPrivate)return;
      loaded = true;
      imported = result;
      indexHistory(result);
      showLatestVitals?.(latestVitals(imported?.metrics), readingStatus);
    }).catch(() => {if(signedIn()&&thToken===token&&reader===readPrivate)error = true;}).finally(() => {
      privateRead = null;
      if(!signedIn()||thToken!==token)return;
      if(reader!==readPrivate){sync();return;}
      lastChecked = new Date().toISOString();
      updateSyncControls();
      if (!panel.hidden) render();
    });
    updateSyncControls();
    if (!panel.hidden) render();
  }
  function checkScheduledSync() {
    if (document.hidden || !readPrivate || privateRead || !signedIn()) return;
    const now = Date.now();
    const [day, time] = easternClock.format(now).split(' ');
    if (time < '08:31' || now - lastAutoCheck < (time >= '09:31' ? 30 : 5) * 60 * 1000) return;
    const exportTime = Date.parse(imported?.exportModifiedTime);
    const fresh = !error && Number.isFinite(exportTime) && easternClock.format(exportTime) >= day + ' 08:30';
    if (lastAutoDay === day && fresh) return;
    lastAutoDay = day;
    lastAutoCheck = now;
    sync();
  }
  function placeSyncControls() {
    if (mobile.matches) panel.prepend(syncControls);
    else (connection.closest('.th-account') || connection).before(syncControls);
  }
  function route() {
    const active = location.hash === '#medical-apple-health';
    const leaving = !active && dashboard.hasAttribute('data-apple-health');
    if (leaving) loaded = false;
    dashboard.toggleAttribute('data-apple-health', active);
    panel.hidden = !active;
    syncControls.hidden = !active;
    if (!active && dialog.open) dialog.close();
    if (active) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
    if (scanner?.isConnected && scannerHome?.isConnected) {
      scanner.toggleAttribute('data-apple-health-scanner',active);
      if (active && scanner.parentElement !== scannerSlot) scannerSlot.replaceChildren(scanner);
      else if (!active && scanner.parentElement !== scannerHome) scannerHome.append(scanner);
    }
    if (leaving && location.hash) requestAnimationFrame(()=>document.getElementById(location.hash.slice(1))?.scrollIntoView());
    if (active && !loaded) {
      checkScheduledSync();
      sync();
    }
  }
  syncButton.addEventListener('click',sync);
  mobile.addEventListener('change',placeSyncControls);
  document.addEventListener('DOMContentLoaded',placeSyncControls,{once:true});
  document.addEventListener('visibilitychange',checkScheduledSync);
  window.setInterval(checkScheduledSync,15000);
  window.addEventListener('hashchange',route);
  window.thMedicalAppleHealth = {
    summarize,
    connect(reader) {readPrivate = reader;loaded = false;route();sync();},
    attachScanner(figure, home, vitals, composition = [], updateVitals, vitalHistory = []) {
      if (scanner && scanner !== figure && scanner.parentElement === scannerSlot) scanner.remove();
      scanner = figure;
      scannerHome = home;
      savedVitals = vitals;
      savedVitalHistory = vitalHistory;
      indexHistory(imported);
      scaleReadings = composition;
      showLatestVitals = updateVitals;
      showLatestVitals?.(latestVitals(imported?.metrics), readingStatus);
      route();
      if (!panel.hidden) render();
    }
  };
  placeSyncControls();
  route();
})();
