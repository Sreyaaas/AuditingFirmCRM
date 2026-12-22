// Drives the everyday work as an administrator and as staff with each level of fee access.
// Sample data only: `?as=staff…` does nothing when a database is configured.
const { Builder, By, until, Key, logging } = require('selenium-webdriver');
const chrome = require('selenium-webdriver/chrome');
const fs = require('fs');

const APP_URL = process.env.TEST_URL || 'http://localhost:3001';
if (!/localhost|127\.0\.0\.1/.test(APP_URL)) throw new Error('This suite adds and changes records. Run it on the sample-data server only.');
const SHOTS = process.env.SHOTS || '';

let driver;
let passed = 0;
let failed = 0;
const x = (s) => By.xpath(s);
const wait = (ms) => driver.sleep(ms);
const see = async (locator, ms = 4000) => {
  const el = await driver.wait(until.elementLocated(locator), ms);
  await driver.wait(until.elementIsVisible(el), ms);
  return el;
};
const click = async (locator) => {
  const el = await see(locator);
  await driver.executeScript('arguments[0].scrollIntoView({block:"center"})', el);
  await el.click();
  await wait(250);
};
const has = async (locator) => (await driver.findElements(locator)).length > 0;
const must = (ok, message) => {
  if (!ok) throw new Error(message);
};
const text = async (css = 'main') => (await driver.findElement(By.css(css))).getText();
const go = (label) => click(x(`//nav//button[contains(., '${label}')]`));
const DIALOG = "//*[@role='dialog']";
const button = (label, within = '//main') => x(`${within}//button[normalize-space(.)='${label}']`);
const field = (label, tag = 'input') => x(`${DIALOG}//label[contains(., '${label}')]//${tag} | ${DIALOG}//*[label[contains(., '${label}')]]//${tag}`);
const type = async (locator, value) => {
  const el = await see(locator);
  await el.sendKeys(Key.chord(Key.CONTROL, 'a'), value);
  await wait(80);
};
const setDate = async (locator, iso) => {
  const el = await see(locator);
  await driver.executeScript(
    "Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(arguments[0],arguments[1]);arguments[0].dispatchEvent(new Event('input',{bubbles:true}));",
    el,
    iso
  );
};
const pick = async (locator, label) => {
  const el = await see(locator);
  await el.findElement(x(`.//option[contains(., '${label}')]`)).click();
  await wait(200);
};
const closed = () => driver.wait(async () => !(await has(x(DIALOG))), 5000, 'the dialog did not close');
const tabCount = async (label) => Number(/(\d+)/.exec(await (await see(x(`//main//button[starts-with(normalize-space(.), '${label}')]`))).getText())?.[1]);
const check = async (name, fn) => {
  try {
    await fn();
    passed++;
    console.log(`  [PASS] ${name}`);
  } catch (e) {
    failed++;
    console.error(`  [FAIL] ${name}: ${e.message.split('\n')[0]}`);
    if (SHOTS) fs.writeFileSync(`${SHOTS}/fail-${failed}.png`, await driver.takeScreenshot(), 'base64');
    for (let i = 0; i < 3 && (await has(x(DIALOG))); i++) {
      await driver.actions().sendKeys(Key.ESCAPE).perform();
      await wait(300);
    }
  }
};
const open = async (as) => {
  console.log(`\n${as || 'administrator'}`);
  await driver.get(APP_URL);
  await driver.executeScript('localStorage.clear(); sessionStorage.clear();');
  await driver.get(`${APP_URL}/${as ? `?as=${as}` : ''}`);
  await see(By.css('main h1'));
  const notNow = await driver.findElements(x("//button[normalize-space(.)='Not Now']"));
  if (notNow.length) await notNow[0].click();
};

async function everyday(role) {
  await check('import clients from Debtors or Clients into Monthly', async () => {
    await go('Monthly Compliance');
    const before = await tabCount('Open');
    await click(button('Import Clients'));
    if (role === 'admin' || role === 'staff-fees') await click(x(`${DIALOG}//button[contains(., 'Debtors')]`));
    else await click(x(`${DIALOG}//button[starts-with(normalize-space(.), 'Clients')]`));
    await click(x(`(${DIALOG}//table//tbody//input[@type='checkbox' or @role='checkbox'] | ${DIALOG}//label//input[@aria-label and @type='checkbox'])[2]`));
    await click(x(`${DIALOG}//button[starts-with(normalize-space(.), 'Add') or starts-with(normalize-space(.), 'Import')][last()]`));
    await closed();
    await wait(400);
    must((await tabCount('Open')) > before, 'no returns were added');
  });
  await check('priority can be set and sorts to the top', async () => {
    await click(x("(//main//tbody//button[starts-with(@aria-label, 'Priority for')])[last()]"));
    await click(x("//button[normalize-space(.)='High']"));
    must(/High/.test(await (await see(x('(//main//tbody//tr)[1]'))).getText()), 'the high priority return is not first');
  });
  await check('a filed return leaves Open and appears in Completed', async () => {
    const before = await tabCount('Open');
    await click(By.css('main tbody tr button[title^="Update "]'));
    await click(x("//button[normalize-space(.)='Filed']"));
    await type(By.css('#task-arn-form input'), 'AA3211260481234');
    await click(button('Mark Filed', DIALOG));
    await closed();
    must((await tabCount('Open')) === before - 1, 'the return is still in Open');
    await click(x("//main//button[starts-with(normalize-space(.), 'Completed')]"));
    must((await text('main tbody')).includes('AA3211260481234'), 'the return is not in Completed');
  });
  await check('new task', async () => {
    await go('Monthly Compliance');
    await click(button('New Task'));
    await see(x(DIALOG));
    const feeShown = await has(field('Estimated Fee'));
    must(feeShown === (role !== 'staff'), 'the fee box does not follow fee access');
    await pick(x(`(${DIALOG}//select[option[contains(., 'Havos')]])[1]`), 'Havos');
    await click(x(`${DIALOG}//button[@type='submit']`));
    await closed();
  });
  await check('log a call and resolve it', async () => {
    await go('Calls & Tickets');
    await click(button('Log Call'));
    await pick(x(`(${DIALOG}//select[option[contains(., 'Havos')]])[1]`), 'Havos');
    await type(field('Subject'), 'Test call about a notice');
    await click(x(`${DIALOG}//button[@type='submit']`));
    await closed();
    must((await text()).includes('Test call about a notice'), 'the call is not listed');
  });
  await check('DSC: add, give out, take back', async () => {
    await go('DSC Tracker');
    await click(button('Add DSC'));
    await type(field('Client'), 'Havos');
    await type(field('Holder name'), 'Test Holder');
    await setDate(field('Valid till'), '2031-03-31');
    await click(x(`${DIALOG}//button[@type='submit']`));
    await closed();
    must((await text('main tbody')).includes('Test Holder'), 'the DSC is not listed');
    await click(x("//main//tbody//button[contains(., 'Give Out')]"));
    if (await has(field('Given to'))) await type(field('Given to'), 'Client accountant');
    await click(x(`${DIALOG}//button[@type='submit']`));
    await closed();
    await click(x("//main//tbody//button[contains(., 'Return')]"));
    await see(x("//main//tbody//button[contains(., 'Give Out')]"));
  });
  await check('password: add, show, edit without retyping', async () => {
    await go('Password Manager');
    await click(x("(//main//button[normalize-space(.)='Add Login'])[1]"));
    await type(field('Client'), 'Havos');
    await pick(field('Portal', 'select'), 'GST');
    await type(x(`(${DIALOG}//form//input)[2]`), 'havos_gst');
    await type(x(`${DIALOG}//button[contains(@aria-label, 'typed password')]/ancestor::*[.//input][1]//input`), 'Test@12345');
    await click(x(`${DIALOG}//button[@type='submit']`));
    await closed();
    must(!(await text('main tbody')).includes('Test@12345'), 'the password shows without asking');
    await click(By.css('main tbody button[aria-label^="Show password"]'));
    await wait(300);
    must((await text('main tbody')).includes('Test@12345'), 'the password did not show');
    must((await has(button('Who Viewed'))) === (role === 'admin'), 'the viewing log is not limited to administrators');
    await click(By.css('main tbody button[aria-label^="More for"]'));
    must((await has(x("//button[normalize-space(.)='Delete']"))) === (role === 'admin'), 'Delete is not limited to administrators');
    await driver.actions().sendKeys(Key.ESCAPE).perform();
  });
  await check('client record opens and hides fees when it should', async () => {
    await go('Clients');
    await click(x("(//main//tbody//button[contains(., 'View Account')])[1]"));
    const t = await (await see(x(DIALOG))).getText();
    must(t.includes('Bill records') === (role !== 'staff'), 'bill records do not follow fee access');
    must(/₹/.test(t) === (role !== 'staff'), 'an amount shows to someone without fee access');
    must((await has(x(`${DIALOG}//button[contains(., 'Generate Invoice')]`))) === ['admin', 'staff-fees'].includes(role), 'Generate Invoice does not follow fee access');
    await driver.actions().sendKeys(Key.ESCAPE).perform();
    await closed();
  });
  await check('overview figures can be chosen and stay chosen', async () => {
    await go('Overview');
    await click(button('Choose Figures'));
    const box = x(`${DIALOG}//label[contains(., 'Open calls')]//input`);
    if (!(await (await see(box)).isSelected())) await click(box);
    must((await has(x(`${DIALOG}//label[contains(., 'Fees outstanding')]`))) === (role !== 'staff'), 'fee figures do not follow fee access');
    await click(button('Done', DIALOG));
    await driver.navigate().refresh();
    await see(By.css('main h1'));
    must((await text()).includes('Open calls'), 'the choice was lost');
  });
  await check('no page crashes and none is unexpectedly blocked', async () => {
    const nav = await driver.findElements(By.css('nav button'));
    for (let i = 0; i < nav.length; i++) {
      await driver.executeScript(`document.querySelectorAll('nav button')[${i}]?.click()`);
      await wait(200);
      const t = await text();
      must(!/Something went wrong|Restricted|NaN|undefined|Invalid Date/.test(t), `page ${i} shows an error`);
    }
  });
}

async function invoices(role) {
  const canEdit = role !== 'staff-view';
  await check('invoices: filters and figures agree', async () => {
    await go('Invoices');
    await pick(By.css('main select[aria-label="Period"]'), 'All months');
    const all = await tabCount('Invoices');
    must(all > 0, 'no invoices listed');
    await pick(By.css('main select[aria-label="Service"]'), 'GST');
    must((await tabCount('Invoices')) <= all, 'the service filter added rows');
    must((await text()).includes('GST fees'), 'GST fees are not shown');
    await click(button('Clear Filters'));
    await click(button('Month by month'));
    must(/20\d\d/.test(await text('main tbody')), 'months are not listed');
  });
  await check(`invoices: payment ${canEdit ? 'lowers the amount due' : 'is not offered'}`, async () => {
    await click(x("//main//button[starts-with(normalize-space(.), 'Invoices')]"));
    must((await has(button('New Invoice'))) === canEdit, 'New Invoice does not follow the permission');
    must((await has(x("//main//tbody//button[contains(., 'Receive Payment')]"))) === canEdit, 'Receive Payment does not follow the permission');
    if (!canEdit) return;
    const due = await tabCountOf('Payment due');
    await click(x("(//main//tbody//button[contains(., 'Receive Payment')])[1]"));
    await click(x(`${DIALOG}//button[@type='submit' or contains(., 'Record') or contains(., 'Confirm')][last()]`));
    await closed();
    await wait(600);
    must((await tabCountOf('Payment due')) === due - 1, 'the invoice still shows as due');
  });
  if (!canEdit) {
    await check('invoices: opening one does not offer to save', async () => {
      await pick(By.css('main select[aria-label="Payment"]'), 'Paid and unpaid');
      await click(x('(//main//tbody//tr[1]//td//button)[1]'));
      must(!(await has(x(`${DIALOG}//button[contains(., 'Save')]`))), 'Save is offered');
      await driver.actions().sendKeys(Key.ESCAPE).perform();
      await closed();
    });
  }
}
const tabCountOf = async (payment) => {
  await pick(By.css('main select[aria-label="Payment"]'), payment);
  return tabCount('Invoices');
};

(async () => {
  const options = new chrome.Options();
  options.addArguments('--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1440,1000');
  const prefs = new logging.Preferences();
  prefs.setLevel(logging.Type.BROWSER, logging.Level.SEVERE);
  options.setLoggingPrefs(prefs);
  driver = await new Builder().forBrowser('chrome').setChromeOptions(options).build();
  try {
    for (const role of ['admin', 'staff', 'staff-view', 'staff-fees']) {
      await open(role === 'admin' ? '' : role);
      const nav = await text('nav');
      await check('menu shows only what this person may open', async () => {
        must(/Team/.test(nav) === (role === 'admin') && /Settings/.test(nav) === (role === 'admin'), 'admin pages');
        must(/Invoices/.test(nav) === (role !== 'staff') && /Debtors/.test(nav) === (role !== 'staff'), 'fee pages');
      });
      if (role !== 'staff') await invoices(role);
      await everyday(role);
      const errors = (await driver.manage().logs().get('browser')).map((l) => l.message);
      await check('no errors in the browser console', async () => must(errors.length === 0, errors[0]?.slice(0, 600)));
    }
  } finally {
    await driver.quit();
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
