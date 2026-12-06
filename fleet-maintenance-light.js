window.tiszodMaintenanceLight = function (tasks, dueState, loaded, failed) {
  let signal = 'off';
  let label = failed ? 'Service status unavailable' : 'Loading service status';
  if (loaded) {
    signal = 'green';
    label = 'No maintenance due';
    for (const task of tasks) {
      const {days, remaining} = dueState(task);
      if ((days !== null && days < 0) || (remaining !== null && remaining < 0)) {
        signal = 'red';
        label = 'Maintenance overdue';
        break;
      }
      if (days === 0 || remaining === 0) {
        signal = 'yellow';
        label = 'Maintenance due';
      }
    }
  }
  return '<span class="fleet-maintenance-light" data-signal="' + signal + '">' +
    '<span>' + label + '</span><span class="fleet-signal-housing" aria-hidden="true">' +
    '<i class="fleet-signal-lens fleet-signal-red"></i>' +
    '<i class="fleet-signal-lens fleet-signal-yellow"></i>' +
    '<i class="fleet-signal-lens fleet-signal-green"></i></span></span>';
};
