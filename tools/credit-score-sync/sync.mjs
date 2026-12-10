import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const workbook = process.env.TISZOD_SCORE_WORKBOOK;
const directory = join(process.env.LOCALAPPDATA, 'TisZod', 'CreditScores');
const setup = process.argv.includes('--setup');
const sheetsOrigin = 'https://docs.google.com';
if (!workbook || !/^[\w-]+$/.test(workbook)) throw new Error('The private workbook ID is missing.');

const bureaus = ['TransUnion', 'Equifax'];
const scorePattern = /^(?:[3-7]\d{2}|8[0-4]\d|850)$/;
const timestampPattern = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)?$/;
await mkdir(directory, { recursive: true });
const context = await chromium.launchPersistentContext(join(directory, 'profile'), {
  channel: 'chrome', headless: false
});
await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: sheetsOrigin });

async function waitFor(page, locator, message) {
  try {
    await locator.waitFor({ state: 'visible', timeout: setup ? 300000 : 20000 });
  } catch {
    throw new Error(message);
  }
}

async function readScores() {
  const page = context.pages()[0] || await context.newPage();
  await page.goto('https://www.creditkarma.com/', { waitUntil: 'domcontentloaded' });
  if (setup) console.log('If prompted, sign in to Credit Karma and open the dashboard that shows both bureaus.');
  const results = [];
  for (const bureau of bureaus) {
    const name = new RegExp('Your ' + bureau + ' credit score was updated .+ and it is (\\d{3})\\b', 'i');
    const matching = page.getByRole('link', { name });
    await waitFor(page, matching.first(), bureau + ' is unavailable. Open the dashboard and sign in if needed.');
    const scores = await matching.evaluateAll(links => links.map(link => link.getAttribute('aria-label') || link.innerText || ''));
    const values = [...new Set(scores.map(label => name.exec(label)?.[1]).filter(Boolean))];
    if (values.length !== 1 || !scorePattern.test(values[0])) throw new Error(bureau + ' could not be read unambiguously.');
    results.push(values[0]);
  }
  return results;
}

async function readReports() {
  const page = await context.newPage();
  const reports = [];
  for (const bureau of bureaus) {
    await page.goto('https://www.creditkarma.com/credit-health/' + bureau.toLowerCase() + '/credit-report', { waitUntil: 'domcontentloaded' });
    const date = page.getByRole('combobox', { name: 'Select Date' });
    await waitFor(page, date, bureau + ' report is unavailable. Sign in to Credit Karma.');
    await waitFor(page, page.getByRole('heading', { name: 'Accounts', exact: true }), bureau + ' account section did not load.');
    const reportDate = await date.evaluate(select => select.selectedOptions[0]?.textContent.trim());
    if (!reportDate || !Number.isFinite(Date.parse(reportDate))) throw new Error(bureau + ' report date could not be verified.');
    const accounts = await page.evaluate(() => {
      const headings = [...document.querySelectorAll('h3')];
      return headings.filter(heading => /^(AUTO LOANS|MORTGAGES?|HOME LOANS)$/i.test(heading.textContent.trim()))
        .flatMap(heading => [...heading.nextElementSibling.children].map(row => {
          const fields = row.querySelector('header')?.innerText.split('\n').map(value => value.trim()).filter(Boolean) ?? [];
          const amount = fields.find(value => /^\$[\d,]+(?:\.\d{2})?$/.test(value));
          const status = fields.find(value => /^(Open|Closed)$/i.test(value));
          const reported = fields.find(value => /^Reported:/i.test(value));
          if (!fields[0] || !status || !reported) throw new Error('A secured loan did not match the expected report layout.');
          return { name: fields[0], group: heading.textContent.trim(), balance: amount ? Number(amount.replace(/[$,]/g, '')) : null, status, reported: reported.replace(/^Reported:\s*/i, '') };
        }));
    });
    reports.push({ bureau, reportDate, accounts });
  }
  await page.close();
  return reports;
}

async function writeScores(values, reports) {
  const page = await context.newPage();
  await page.goto(sheetsOrigin + '/spreadsheets/d/' + workbook + '/edit', { waitUntil: 'domcontentloaded' });
  if (setup) console.log('If prompted, sign in to Google with editing access to the TisZod workbook.');
  const sheet = page.getByText('Personal Finance Settings', { exact: true }).filter({ visible: true }).first();
  await waitFor(page, sheet, 'The Personal Finance Settings tab is unavailable. Check Google sign-in and workbook access.');
  await sheet.click();

  const nameBox = page.getByRole('textbox', { name: 'Name box', exact: false });
  await waitFor(page, nameBox, 'The Google Sheets range box is unavailable.');
  async function select(range) {
    await nameBox.fill(range);
    await nameBox.press('Enter');
  }
  async function copyRange(range, allowBlank = false) {
    await select(range);
    await page.evaluate(() => navigator.clipboard.writeText(''));
    await page.keyboard.press('Control+c');
    let text = '';
    for (let tries = 0; tries < 10 && !text; tries++) {
      await new Promise(resolve => setTimeout(resolve, 200));
      text = await page.evaluate(() => navigator.clipboard.readText());
    }
    if (!text && !allowBlank) throw new Error('Could not read or confirm the selected range.');
    return text;
  }
  async function readRange() {
    return (await copyRange('D1:E4')).replace(/\r/g, '').replace(/\n$/, '').split('\n').map(line => line.split('\t'));
  }

  const existing = await readRange();
  if (existing.length < 2 || existing.length > 4 || existing.some(row => row.length > 2 ||
      (row[0] && !scorePattern.test(row[0])) || (row[1] && !timestampPattern.test(row[1]))) ||
      existing.slice(0, 2).some(row => !scorePattern.test(row[0]) || !timestampPattern.test(row[1]))) {
    throw new Error('The workbook score cells do not match the expected layout. No data was written.');
  }
  const now = new Date().toISOString();
  const output = values.map(value => [value, now]);
  const prior = existing.slice(0, 2);
  const payload = [...output, ...prior].map(row => row.join('\t')).join('\n');
  await select('D1');
  await page.evaluate(text => navigator.clipboard.writeText(text), payload);
  await page.keyboard.press('Control+v');
  const verified = await readRange();
  if (verified.length < 4 || verified.slice(0, 4).map(row => row.join('\t')).join('\n') !== payload) {
    throw new Error('Google Sheets did not confirm the saved values and timestamps.');
  }
  const marker = (await copyRange('D8', true)).trim();
  if (marker && marker !== 'Credit Karma Report Sync v1') throw new Error('The report sync destination is occupied.');
  // Store the snapshots together so the portal can validate a complete check.
  const json = JSON.stringify({ checkedAt: now, reports });
  if (json.length > 45000) throw new Error('The credit report exceeds the workbook cell limit.');
  await select('D8');
  await page.evaluate(text => navigator.clipboard.writeText(text), 'Credit Karma Report Sync v1\t' + json);
  await page.keyboard.press('Control+v');
  if ((await copyRange('D8')).trim() !== 'Credit Karma Report Sync v1' ||
      !(await copyRange('E8')).includes(now)) throw new Error('Google Sheets did not confirm the report snapshots.');
  await page.evaluate(() => navigator.clipboard.writeText(''));
  console.log('Verified the latest Credit Karma report check in the TisZod workbook.');
}

try {
  const scores = await readScores();
  const reports = await readReports();
  await writeScores(scores, reports);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await context.close();
}
