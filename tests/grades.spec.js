const path = require('path');
const { test, expect } = require('@playwright/test');
const { createCloud, openDevice, unlockTeacher } = require('./helpers');

// 匯入 Excel 成績表：空白＝缺，寫字（X、請假）不算缺，還沒開始登記的欄不算；家長頁顯示自己孩子缺的成績
test('匯入成績表：找出缺的成績，家長頁第四欄（手機「成績」分頁）看得到', async ({ browser }) => {
    const cloud = createCloud();
    const room = await openDevice(browser, cloud);
    await room.clock.setFixedTime(new Date(2026, 11, 11, 9, 0, 0));
    await unlockTeacher(room, 'settings');
    await room.locator('#grades-open').click();
    await expect(room.locator('#grades-status')).toHaveText('還沒有匯入過。');
    await room.locator('#grades-file').setInputFiles(path.join(__dirname, 'fixtures', 'grades-sample.xlsx'));
    // 數習 U1、U2 和 聽考 L1、L2 算（U3 沒人登記、平均欄不算）；5 號整份空白不算、6 號都有登記
    await expect(room.locator('#grades-status')).toContainText('讀到 4 個已經開始登記的項目');
    await expect(room.locator('#grades-status')).toContainText('4 位同學有缺');
    const list = room.locator('#grades-list');
    await expect(list).toContainText('1 號　聽考L2');
    await expect(list).toContainText('2 號　數習U1');
    await expect(list).toContainText('3 號　數習U2');
    await expect(list).toContainText('4 號　聽考L1');
    await expect(list).not.toContainText('5 號');
    await expect(list).not.toContainText('甲');
    await room.locator('#grades-save').click();
    await expect.poll(() => cloud.board('main')?.daily?.grades?.missing).toEqual({ 1: ['聽考L2'], 2: ['數習U1'], 3: ['數習U2'], 4: ['聽考L1'] });
    await expect(room.locator('#grades-status')).toContainText('2026-12-11 09:00 匯入的');

    const code = await room.evaluate(() => state.students.find((s) => s.id === 2).parentCode);
    await expect.poll(() => cloud.view(code)?.today?.grades?.items, { timeout: 20000 }).toEqual(['數習U1']);
    expect(Object.keys(cloud.view(code)).length).toBeLessThanOrEqual(6);
    // 雲端上沒有姓名
    expect(JSON.stringify(cloud.board('main').daily.grades)).not.toMatch(/[甲乙丙丁戊己]/);

    // 家長（電腦）：第四欄
    const parent = await openDevice(browser, cloud, { query: '?p=' + code });
    await parent.clock.setFixedTime(new Date(2026, 11, 11, 9, 0, 0));
    await parent.reload();
    const grades = parent.locator('#parent-grades');
    await expect(grades).toBeVisible({ timeout: 20000 });
    await expect(grades).toContainText('缺的成績（1）');
    await expect(grades).toContainText('數習：U1');
    expect((await grades.boundingBox()).x).toBeGreaterThan(900);

    // 家長（手機）：「成績」分頁
    const phone = await openDevice(browser, cloud, { query: '?p=' + code, viewport: { width: 390, height: 844 } });
    await phone.clock.setFixedTime(new Date(2026, 11, 11, 9, 0, 0));
    await phone.reload();
    const tab = phone.locator('#parent-tab-grades');
    await expect(tab).toHaveText('成績（1）', { timeout: 20000 });
    await expect(phone.locator('#parent-grades')).toBeHidden();
    await tab.click();
    await expect(phone.locator('#parent-grades')).toBeVisible();
    // 成績在分頁按鈕下面（跟其他分頁一樣）
    expect((await phone.locator('#parent-grades').boundingBox()).y).toBeGreaterThan((await phone.locator('#parent-tabs').boundingBox()).y);

    // 老師按「不給家長看」：家長頁的成績就不見
    await room.locator('#grades-clear').click();
    await expect.poll(() => cloud.view(code)?.today?.grades, { timeout: 20000 }).toBeUndefined();
    await expect(grades).toBeHidden();
});
