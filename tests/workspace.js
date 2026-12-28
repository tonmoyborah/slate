// Executed in the preview after the WebKit drawing checks.
const [sample] = all;
const make = (id, status, project, active = Date.now()) =>
  ({ ...sample, id, title: id, status, project, folder: 'site', active, since: active });
const rows = [make('one', 'working', '/a/site'), make('two', 'working', '/b/site'),
  make('old', 'idle', '/a/site', Date.now() - 10 * DAY)];
slate.data(rows);
slate.data(rows.map(d => ({ ...d })));
workspace('Projects');
if (desk.querySelectorAll('summary').length !== 2) throw Error('Project collision');
threadRow(rows[2]).click();
if (focus !== 'old' || !shown.includes('old')) throw Error('Missing project detail');
pick('now'); openUp('two'); workspace('Actions');
if (desk.querySelector('select').value !== 'two') throw Error('Watch selected another agent');
const draft = desk.querySelector('textarea');
draft.value = 'New plan'; draft.dispatchEvent(new Event('input'));
slate.data(rows.map(d => ({ ...d, count: 3 })));
if (draft.value !== 'New plan' || !draft.isConnected) throw Error('Lost draft');
desk.querySelector('select').value = 'one';
desk.querySelector('select').nextElementSibling.click();
slate.data([{ ...rows[0], status: 'done' }, ...rows.slice(1)]);
if (!watches().some(w => w.target === 'two' && w.result === 'Finished')) throw Error('Missing follow-up');
desk.close();
return true;
