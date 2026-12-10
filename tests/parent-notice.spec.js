const { test, expect } = require('@playwright/test');
const { createCloud, openDevice, unlockTeacher } = require('./helpers');

// 家長頁：回條／繳費放在缺交最上面、近期重要日期倒數、家長按「我看過了」老師看得到
test('家長頁：回條繳費標未交、重要日期倒數、家長已讀老師看得到', async ({ browser }) => {
    const cloud = createCloud();
    const room = await openDevice(browser, cloud);
    await room.clock.setFixedTime(new Date(2026, 11, 11, 9, 0, 0));
    await room.evaluate(() => setMorningEnabled(true));
    await expect.poll(() => cloud.board('main')?.daily?.enabled).toBe(true);
    await room.waitForTimeout(500);
    const code = await room.evaluate(() => state.students.find((s) => s.id === 12).parentCode);
    await room.evaluate(() => {
        const d = state.daily;
        state.daily = { ...d, contact: { ...d.contact, reminders: [
            { text: '畢旅', date: '2026-12-18', before: 3, countdown: true },
            { text: '回條截止', date: '2026-12-12', before: 2, countdown: false },
            { text: '已經過了', date: '2026-12-01', before: 2, countdown: false }],
            history: { '2026-12-11': ['國習L11', '交跳蚤市集回條'] } } };
        ['線段圖練習卷', '跳蚤市集回條', '班費繳費'].forEach((n) => { if (!state.assignments.includes(n)) state.assignments.push(n); });
        ['線段圖練習卷', '跳蚤市集回條', '班費繳費'].forEach((n) => setStudentStatus(n, 12, 'missing'));
        syncStateToCloud(true); syncDaily(true);
    });
    await expect.poll(() => cloud.view(code)?.contact?.events?.map((e) => e.text).join(','), { timeout: 20000 }).toBe('回條截止,畢旅');

    const parent = await openDevice(browser, cloud, { query: '?p=' + code });
    await parent.clock.setFixedTime(new Date(2026, 11, 11, 9, 0, 0));
    await parent.reload();
    await expect(parent.locator('#parent-contact')).toBeVisible({ timeout: 20000 });

    // 回條、繳費排在缺交最前面，標「未交」
    const missing = parent.locator('.pg-col-missing .pg-card');
    await expect(missing.nth(0)).toContainText('未交');
    await expect(missing.nth(0)).toContainText('跳蚤市集回條');
    await expect(missing.nth(1)).toContainText('班費繳費');
    await expect(missing.nth(2)).toContainText('缺交');
    await expect(missing.nth(2)).toContainText('線段圖練習卷');

    // 近期重要日期：過期的不顯示，明天、倒數 7 天
    const events = parent.locator('#parent-events');
    await expect(events).toBeVisible();
    await expect(events).toContainText('回條截止 明天');
    await expect(events).toContainText('畢旅 倒數 7 天');
    await expect(events).not.toContainText('已經過了');
    // 電腦上：重要日期在最右邊那欄，整頁不用往下捲
    const box = await events.boundingBox();
    expect(box.x).toBeGreaterThan(900);

    // 家長按「我看過了」
    const seenBtn = parent.locator('#parent-seen-btn');
    await expect(seenBtn).toHaveText('👀 點擊表示我看過了');
    await seenBtn.click();
    await expect(seenBtn).toHaveText(/今天已讀（09:00）/);
    await expect(seenBtn).toBeDisabled();
    await expect.poll(() => cloud.view('R' + code)?.seen).toBe('2026-12-11 09:00');

    // 老師：家長已讀情況
    await unlockTeacher(room);
    await room.evaluate(() => openParentSeen());
    await expect(room.locator('#parent-seen-summary')).toHaveText(`近 3 天看過：1 / ${await room.evaluate(() => state.students.length)} 位家長`);
    await expect(room.locator('#parent-seen-list')).toContainText('12 號 今天 09:00');
    await expect(room.locator('#parent-seen-list')).toContainText('還沒按過');

    // 老師重新上傳家長資料，已讀紀錄不會被蓋掉
    const before = JSON.stringify(cloud.view(code).items);
    await room.evaluate(() => { setStudentStatus('線段圖練習卷', 12, false); syncStateToCloud(true); });
    await expect.poll(() => JSON.stringify(cloud.view(code)?.items), { timeout: 20000 }).not.toBe(before);
    expect(cloud.view('R' + code)?.seen).toBe('2026-12-11 09:00');
});
