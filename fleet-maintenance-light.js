function escapeMaintenanceText(value) {
  const entities = {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'};
  return String(value ?? '').replace(/[&<>"']/g, character => entities[character]);
}

window.tiszodMaintenanceLight = function (tasks, dueState, loaded, failed) {
  const overdue = [];
  const due = [];
  const upcoming = [];
  if (loaded) {
    for (const task of tasks) {
      const {days, remaining, reason, upcomingInspection} = dueState(task);
      if ((days !== null && days < 0) || (remaining !== null && remaining < 0)) {
        overdue.push({name: task.task, reason});
      } else if (upcomingInspection) {
        upcoming.push({name: task.task, reason});
      } else if (days === 0 || remaining === 0) {
        due.push({name: task.task, reason});
      }
    }
  }

  let signal = 'off';
  let label = failed ? 'Service status unavailable' : 'Loading service status';
  if (loaded) {
    signal = overdue.length ? 'red' : due.length || upcoming.length ? 'yellow' : 'green';
    label = overdue.length ? 'Maintenance overdue' : due.length ? 'Maintenance due' : upcoming.length ? 'Inspection due soon' : 'No maintenance due';
  }

  const indicator = '<span class="fleet-maintenance-light" data-signal="' + signal + '">' +
    '<span>' + label + '</span><span class="fleet-signal-housing" aria-hidden="true">' +
    '<i class="fleet-signal-lens fleet-signal-red"></i>' +
    '<i class="fleet-signal-lens fleet-signal-yellow"></i>' +
    '<i class="fleet-signal-lens fleet-signal-green"></i></span></span>';
  if (!overdue.length && !due.length && !upcoming.length) return indicator;

  function section(heading, items) {
    if (!items.length) return '';
    return '<div class="fleet-maintenance-group">' + heading + '</div><ul>' +
      items.map(({name, reason}) => '<li>' + escapeMaintenanceText(name) +
        '<span>' + escapeMaintenanceText(reason) + '</span></li>').join('') + '</ul>';
  }

  return '<div class="fleet-maintenance-popover">' +
    '<details><summary aria-label="' + label + '. Show service items">' + indicator +
    '</summary></details><div class="fleet-maintenance-panel">' +
    section('Overdue', overdue) + section('Due now', due) + section('Due soon', upcoming) + '</div></div>';
};
