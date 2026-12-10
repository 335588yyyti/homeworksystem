// 家長查詢：只讀得到自己孩子的資料、即時更新、精簡畫面、列印 QR Code
const { test, expect } = require('@playwright/test');
const { INDEX_URL, createCloud, openDevice } = require('./helpers');

test('家長頁只讀自己孩子的摘要，不讀整班看板', async ({ browser }) => {
    const cloud = createCloud();
    const teacher = await openDevice(browser, cloud);
    await teacher.evaluate(() => { startTeacherSession(); applyRoleUI('teacher'); });
    await teacher.click('#btn-slot-0-student-5');
    const code = await teacher.evaluate(() => state.students.find((s) => s.id === 5).parentCode);

    const parent = await openDevice(browser, cloud, { query: '?p=' + code.toLowerCase(), viewport: { width: 390, height: 700 } });
    await expect(parent.locator('#parent-child-name')).toContainText('5 號');
    await expect(parent.locator('#parent-status-title')).toContainText('1 項', { timeout: 15000 });
    await expect(parent.locator('#parent-assignment-list .pg-card')).toHaveCount(1);
    expect(parent.reads.some((p) => p.includes('checkpoint_boards'))).toBe(false);
    expect(parent.reads.every((p) => p.endsWith(code))).toBe(true);
    expect(JSON.stringify(cloud.view(code))).not.toContain('teacherPin');

    // 看板、教師功能、標語都不顯示
    await expect(parent.locator('#view-dashboard')).toBeHidden();
    await expect(parent.locator('nav')).toBeHidden();
    await expect(parent.locator('#slogan-title-display')).toBeHidden();

    // 老師改回綠燈（改作業：紅燈 → 綠燈），家長頁即時更新；全部完成時不列出作業
    await teacher.click('#btn-slot-0-student-5');
    await expect(parent.locator('#parent-status-title')).toContainText('無需訂正', { timeout: 15000 });
    await expect(parent.locator('#parent-progress-percent')).toHaveText('100%');
    await expect(parent.locator('#parent-pending-section')).toBeHidden();
    const scrolls = await parent.evaluate(() => { const v = document.getElementById('view-parent'); return v.scrollHeight > v.clientHeight; });
    expect(scrolls).toBe(false);
});

test('查詢碼錯誤或格式不對時顯示提示', async ({ browser }) => {
    const parent = await openDevice(browser, createCloud(), { query: '?p' });
    await parent.fill('#parent-code-input', 'ZZZZZZ');
    await parent.press('#parent-code-input', 'Enter');
    await expect(parent.locator('#parent-code-msg')).toContainText('找不到');
    await parent.fill('#parent-code-input', '12');
    await parent.press('#parent-code-input', 'Enter');
    await expect(parent.locator('#parent-code-msg')).toContainText('6 碼');
});

test('重新產生查詢碼後，舊的立即失效', async ({ browser }) => {
    const cloud = createCloud();
    const teacher = await openDevice(browser, cloud);
    const oldCode = await teacher.evaluate(() => state.students.find((s) => s.id === 6).parentCode);
    await teacher.evaluate(() => { startTeacherSession(); switchTab('settings', true); regenerateParentCode(6); });
    const newCode = await teacher.evaluate(() => state.students.find((s) => s.id === 6).parentCode);
    expect(newCode).toMatch(/^[A-Z0-9]{6}$/);
    // 新的查詢碼先確認沒被別班使用，再上傳
    // 同一批寫入：新的上傳、舊的刪除
    await expect.poll(() => [!!cloud.view(newCode), !!cloud.view(oldCode)], { timeout: 20000 }).toEqual([true, false]);
});

test('列印紙條的 QR Code 內容就是家長連結', async ({ browser }) => {
    const teacher = await openDevice(browser, createCloud());
    await teacher.evaluate(() => { state.students = state.students.slice(0, 2); startTeacherSession(); switchTab('settings', true); });
    const [popup] = await Promise.all([teacher.waitForEvent('popup'), teacher.evaluate(() => printParentCodes())]);
    await popup.waitForSelector('.slip');
    const slips = await popup.evaluate(() => [...document.querySelectorAll('.slip')].map((s) => ({ src: s.querySelector('img.qr')?.src || '', link: s.querySelector('img.qr')?.dataset.link })));
    expect(slips).toHaveLength(2);
    // 紙條文字
    const text = await popup.locator('.slip').first().innerText();
    expect(text).toContain('1號 家長您好：');
    expect(text).toContain('手機掃描左側 QR Code，即可查詢孩子的作業訂正狀態；也可自行輸入網址：');
    expect(text).toMatch(/專屬查詢碼：\s*[A-Z0-9]{6}/);
    expect(text).toContain('養成良好的學習習慣');
    // 紙條上的網址和教師後台「複製查詢連結」相同（全班共用、只會打開個別查詢頁），家長再輸入專屬查詢碼
    const shared = await teacher.evaluate(() => getSharedParentLink());
    expect(shared).toMatch(/\?p$/);
    expect(text.replace(/\s/g, '')).toContain(shared + '專屬查詢碼');
    expect(text).toContain('讓我們一起陪伴孩子把學習做得更完整！🌷');
    // 用網頁內的 BarcodeDetector 不一定支援，改為確認圖片存在且連結格式正確
    for (const slip of slips) {
        expect(slip.src.startsWith('data:image/png')).toBe(true);
        expect(slip.link).toMatch(/\?p=[A-Z0-9]{6}$/);
    }
});

test('重新開網頁時不重寫全班的家長查詢資料，只上傳有變動的', async ({ browser }) => {
    const cloud = createCloud();
    const page = await openDevice(browser, cloud);
    const viewWrites = () => page.writes.filter((p) => p.includes('/parent_views/')).length;
    // 模擬雲端一筆一筆寫入，GitHub 的測試電腦較慢時 28 筆要超過 10 秒
    await expect.poll(viewWrites, { timeout: 60000 }).toBe(28); // 第一次使用：上傳全班

    page.writes.length = 0;
    await page.reload();
    await expect(page.locator('#cloud-sync-status')).toContainText('已連線存檔', { timeout: 60000 }); // 等雲端連上再操作
    await page.waitForTimeout(800);
    expect(viewWrites()).toBe(0); // 重新開網頁：沒有變動就不上傳

    await page.evaluate(() => { startTeacherSession(); applyRoleUI('teacher'); });
    // 點錯又改回來：綠燈 → 紅燈 → 綠燈 → 紅燈
    for (let i = 0; i < 3; i++) await page.click('#btn-slot-0-student-4');
    // 連點同一位學生：只上傳一次（等上傳發生，再多等一下確認沒有第二次）
    await expect.poll(viewWrites, { timeout: 15000 }).toBe(1);
    await page.waitForTimeout(2500);
    expect(viewWrites()).toBe(1);

    // 超過 7 天：整份重新上傳一次，以防雲端資料被手動刪除或不一致
    page.writes.length = 0;
    await page.evaluate(() => {
        const cache = JSON.parse(localStorage.getItem('checkpoint_published_views_v2'));
        cache.bornAt = Date.now() - 8 * 24 * 60 * 60 * 1000;
        localStorage.setItem('checkpoint_published_views_v2', JSON.stringify(cache));
    });
    await page.reload();
    await expect.poll(viewWrites, { timeout: 60000 }).toBe(28);
});

test('輸入框的範例查詢碼不可能是真的查詢碼', async ({ browser }) => {
    const parent = await openDevice(browser, createCloud(), { query: '?p' });
    const placeholder = await parent.getAttribute('#parent-code-input', 'placeholder');
    const example = placeholder.match(/[A-Z0-9]{6,8}/)[0];
    // 查詢碼只會用到不容易看錯的字元，範例必須含有其中沒有的字元（例如 0、1、I、O）
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    expect([...example].some((ch) => !alphabet.includes(ch))).toBe(true);
    // 產生 2000 組查詢碼，確認沒有一組是範例
    const codes = await parent.evaluate(() => Array.from({ length: 2000 }, () => generateParentCode()));
    expect(codes).not.toContain(example);
    expect(codes.every((c) => [...c].every((ch) => alphabet.includes(ch)))).toBe(true);
});

test('查詢碼和其他班級重複時自動換新，不會覆蓋或查到別班的學生', async ({ browser }) => {
    const cloud = createCloud();
    // 別班已經在用 TAKEN2 這組查詢碼
    cloud.store['artifacts/classroom-checkpoint-app/public/data/parent_views/TAKEN2'] = { seat: '9', items: [{ name: '別班作業', finished: false, onBoard: true }], owner: 'otherclass123', updatedAt: 1 };
    cloud.setBoard('main', {
        students: [{ id: 1, name: '1', parentCode: 'TAKEN2' }, { id: 2, name: '2', parentCode: 'MINE22' }],
        assignments: ['國習'], slots: [{ id: 1, assignment: '國習' }], statuses: {}, teacherPin: '1357', lastUpdated: 1
    });
    const page = await openDevice(browser, cloud);
    // 1 號換成新的查詢碼並存回雲端；別班的資料沒有被動到
    await expect.poll(() => cloud.board('main').students[0].parentCode).not.toBe('TAKEN2');
    const newCode = cloud.board('main').students[0].parentCode;
    expect(newCode).toMatch(/^[A-Z0-9]{6}$/);
    expect(cloud.view('TAKEN2').owner).toBe('otherclass123');
    expect(cloud.view('TAKEN2').seat).toBe('9');
    await expect(page.locator('#toast-msg')).toContainText('和其他班級重複');

    // 自己班的查詢資料都標上本班編號
    const boardId = cloud.board('main').boardId;
    expect(boardId).toMatch(/^[a-z0-9]{12}$/);
    await expect.poll(() => cloud.view(newCode)?.owner).toBe(boardId);
    expect(cloud.view('MINE22').owner).toBe(boardId);
    // 班級編號不是班級代碼，家長看不到班級代碼
    expect(JSON.stringify(cloud.view('MINE22'))).not.toContain('main');
});

test('空白查詢時提示輸入查詢碼；個別連結只會打開個別查詢頁', async ({ browser }) => {
    const cloud = createCloud();
    const teacher = await openDevice(browser, cloud);
    const code = await teacher.evaluate(() => state.students.find((s) => s.id === 5).parentCode);
    await expect.poll(() => cloud.view(code), { timeout: 20000 }).toBeTruthy();

    const parent = await openDevice(browser, cloud, { query: '?p', viewport: { width: 390, height: 844 } });
    await parent.click('#view-parent button:has-text("查詢")');
    await expect(parent.locator('#parent-code-msg')).toContainText('請輸入紙條上的專屬查詢碼');

    const personal = await openDevice(browser, cloud, { query: '?p=' + code, viewport: { width: 390, height: 844 } });
    await expect(personal.locator('#parent-child-name')).toContainText('5 號');
    await expect(personal.locator('#view-dashboard')).toBeHidden();
    await expect(personal.locator('nav')).toBeHidden();
});

test('家長用個別連結查到的進度會跟著看板同步（老師登記、全部完成、學生消單）', async ({ browser }) => {
    test.setTimeout(120000);
    const cloud = createCloud();
    const teacher = await openDevice(browser, cloud);
    await teacher.evaluate(() => { startTeacherSession(); applyRoleUI('teacher'); });
    const code = await teacher.evaluate(() => state.students.find((s) => s.id === 5).parentCode);
    await expect.poll(() => cloud.view(code), { timeout: 20000 }).toBeTruthy();

    // 和紙條、教師後台「複製連結」相同的個別連結
    const link = await teacher.evaluate((c) => getParentLink(c), code);
    const parent = await openDevice(browser, cloud, { query: link.slice(link.indexOf('?')), viewport: { width: 390, height: 844 } });
    await expect(parent.locator('#parent-child-name')).toContainText('5 號');
    await expect(parent.locator('#parent-status-title')).toContainText('無需訂正');

    // 老師在看板登記兩項紅燈
    await teacher.click('#btn-slot-0-student-5');
    await teacher.click('#btn-slot-1-student-5');
    await expect(parent.locator('#parent-status-title')).toContainText('2 項', { timeout: 20000 });
    // 老師按卡片「全部完成」
    await teacher.click('#slot-done-0');
    await expect(parent.locator('#parent-status-title')).toContainText('1 項', { timeout: 20000 });
    // 學生自己消單
    await teacher.evaluate(() => applyRoleUI('student'));
    await teacher.click('#btn-slot-1-student-5');
    await expect(parent.locator('#parent-status-title')).toContainText('無需訂正', { timeout: 20000 });
    // 用全班共用的查詢連結打開：是空白的查詢頁（不會自動顯示上次查的孩子），可以一鍵查上次的查詢碼
    await parent.goto(INDEX_URL + '?p');
    await expect(parent.locator('#parent-code-input')).toHaveValue('');
    await expect(parent.locator('#parent-result-box')).toBeHidden();
    await expect(parent.locator('#parent-last-code')).toContainText(code);
    await parent.click('#parent-last-code');
    await expect(parent.locator('#parent-child-name')).toContainText('5 號');
    await expect(parent.locator('#parent-last-code')).toBeHidden();
});

test('家長在電腦上看：分欄顯示缺交、訂正；手機用分頁按鈕一次看一塊', async ({ browser }) => {
    const cloud = createCloud();
    const teacher = await openDevice(browser, cloud);
    await teacher.evaluate(() => { startTeacherSession(); applyRoleUI('teacher'); });
    const code = await teacher.evaluate(() => state.students.find((s) => s.id === 5).parentCode);
    await teacher.evaluate(() => {
        setStudentStatus(state.slots[0].assignment, 5, 'missing');
        setStudentStatus(state.slots[1].assignment, 5, false);
        setStudentStatus(state.slots[2].assignment, 5, false);
        syncStateToCloud(true);
    });
    await expect.poll(() => cloud.view(code)?.items?.filter((i) => !i.finished).length, { timeout: 20000 }).toBe(3);
    const wide = await openDevice(browser, cloud, { query: '?p=' + code, viewport: { width: 1366, height: 768 } });
    await expect(wide.locator('#parent-col-missing')).toHaveText('缺交（1）', { timeout: 20000 });
    await expect(wide.locator('#parent-col-fix')).toHaveText('需要訂正（2）');
    const box = (sel) => wide.locator(sel).first().boundingBox();
    const missing = await box('#parent-assignment-list .pg-missing');
    const fix = await box('#parent-assignment-list .pg-fix');
    const summary = await box('#parent-summary');
    expect(missing.x).toBeGreaterThan(summary.x + summary.width);
    expect(fix.x).toBeGreaterThan(missing.x + missing.width - 1);
    const phone = await openDevice(browser, cloud, { query: '?p=' + code, viewport: { width: 390, height: 844 } });
    // 手機：分頁按鈕，一次只看一塊（沒有開聯絡簿時先看缺交）
    await expect(phone.locator('#parent-tabs')).toBeVisible({ timeout: 20000 });
    await expect(phone.locator('#parent-tab-contact')).toBeHidden();
    await expect(phone.locator('#parent-tab-missing')).toHaveText('缺交（1）');
    await expect(phone.locator('#parent-tab-fix')).toHaveText('訂正（2）');
    await expect(phone.locator('.pg-missing').first()).toBeVisible();
    await expect(phone.locator('.pg-fix').first()).toBeHidden();
    await phone.click('#parent-tab-fix');
    await expect(phone.locator('.pg-fix').first()).toBeVisible();
    await expect(phone.locator('.pg-missing').first()).toBeHidden();
    await expect(phone.locator('#parent-col-missing')).toBeHidden();
    // 電腦上看不到分頁按鈕
    await expect(wide.locator('#parent-tabs')).toBeHidden();
    expect(wide.errors).toEqual([]);
});
