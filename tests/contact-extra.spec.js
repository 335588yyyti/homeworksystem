// 聯絡簿進階：國語課次變數、共用號碼、數學頁數記憶、提醒事項、發到 BAND
const { test, expect } = require('@playwright/test');
const { createCloud, openDevice, unlockTeacher } = require('./helpers');

const BAND_URL = 'https://script.google.com/macros/s/TEST_DEPLOY_ID/exec';

async function openEditorAt(browser, cloud, when) {
    const room = await openDevice(browser, cloud, { viewport: { width: 1366, height: 768 } });
    await room.clock.setFixedTime(when);
    await room.evaluate(() => setMorningEnabled(true));
    // 等開啟早自習那次存檔傳回來，免得舊的雲端資料晚到、蓋掉後面的修改
    await expect.poll(() => cloud.board('main')?.daily?.enabled, { timeout: 15000 }).toBe(true);
    await room.waitForTimeout(500);
    await unlockTeacher(room, 'morning');
    return room;
}

test('國語課次：{L}、{甲乙}、{國習頁}帶進聯絡簿，每週一自動 +1，閱讀階梯那週填文字，範本一次套用', async ({ browser }) => {
    const cloud = createCloud();
    // 2026-11-23 是星期一，早上
    const room = await openEditorAt(browser, cloud, new Date(2026, 10, 23, 9, 0, 0));
    await room.click('text=✏️ 編輯');
    await room.click('#contact-fixed summary');
    await room.fill('#contact-lesson', '9');
    await room.click('#contact-fixed-template');
    await expect(room.locator('#contact-fixed-1')).toHaveValue('預習{L}+padlet、{甲乙}本{L}生造、帶直笛');
    await expect(room.locator('#contact-fixed-5')).toHaveValue('國習{L}、{甲乙}本{L}萬花筒、品德學習單#1、閱讀#1、考國{L-1}、週記、帶美勞用具');
    // 週一：L9 是單數課 → 甲
    await expect(room.locator('#contact-input')).toHaveValue('預習L9+padlet\n甲本L9生造\n帶直笛');
    await room.click('#modal-contact >> text=儲存');
    await expect(room.locator('#contact-body')).toContainText('甲本L9生造');
    await expect.poll(() => cloud.board('main').daily?.contact?.lesson, { timeout: 15000 }).toEqual({ tag: 'L9', week: '2026-11-23' });
    // 國習頁：L9 起始頁 70 →「P.70–P.71」；下週 L10 → 78
    expect(await room.evaluate(() => contactFixedFor(state.daily.contact, '2026-11-24'))).toEqual(['國重L9', '國習P.70–71']);
    expect(await room.evaluate(() => contactFixedFor(state.daily.contact, '2026-12-01'))).toEqual(['國重L10', '國習P.78–79']);
    expect(await room.evaluate(() => contactFixedFor(state.daily.contact, '2026-12-02'))).toEqual(['乙本L10詞', '閱讀1', '完成書法作業']);
    // L12 的下一週是閱讀階梯二（{甲乙} 空著、國習 P.102–103），不是 L13
    expect(await room.evaluate(() => contactFixedFor(state.daily.contact, '2026-12-15'))).toEqual(['國重L12', '國習P.94–95']);
    expect(await room.evaluate(() => contactFixedFor(state.daily.contact, '2026-12-21'))).toEqual(['預習閱讀階梯二+padlet', '本閱讀階梯二生造', '帶直笛']);
    expect(await room.evaluate(() => contactFixedFor(state.daily.contact, '2026-12-22'))).toEqual(['國重閱讀階梯二', '國習P.102–103']);
    // 表裡沒有的課（例如自己填 L3）：照課次往下數，國習頁空著讓老師填
    expect(await room.evaluate(() => contactFixedFor({ ...state.daily.contact, lesson: { tag: 'L3', week: '2026-11-23' } }, '2026-12-01'))).toEqual(['國重L4', '國習']);

    // 下週一打開：課次自動變 10
    await room.clock.setFixedTime(new Date(2026, 10, 30, 9, 0, 0));
    await room.click('text=✏️ 編輯');
    await expect(room.locator('#contact-lesson')).toHaveValue('10');
    await room.waitForTimeout(300); // 編輯視窗打開後會先把游標放在早修任務
    await expect(room.locator('#contact-input')).toHaveValue('預習L10+padlet\n乙本L10生造\n帶直笛');
    // 閱讀階梯那週：填文字，國習頁照表（102），{甲乙} 空著，不會自動加
    await room.fill('#contact-input', '');
    await room.fill('#contact-lesson', '閱讀階梯二');
    await room.dispatchEvent('#contact-lesson', 'change');
    await expect(room.locator('#contact-input')).toHaveValue('預習閱讀階梯二+padlet\n本閱讀階梯二生造\n帶直笛');
    await room.click('#modal-contact >> text=儲存');
    await room.waitForTimeout(300);
    expect(await room.evaluate(() => contactFixedFor(state.daily.contact, '2026-12-01'))).toEqual(['國重閱讀階梯二', '國習P.102–103']);
    expect(await room.evaluate(() => contactFixedFor(state.daily.contact, '2026-12-08'))).toEqual(['國重閱讀階梯二', '國習P.102–103']);
    expect(room.errors).toEqual([]);
});

test('同名的「閱讀#」週三、週五共用一組號碼；改比較早的那天不會把號碼改回去', async ({ browser }) => {
    const cloud = createCloud();
    // 2026-11-25 是星期三
    const room = await openEditorAt(browser, cloud, new Date(2026, 10, 25, 9, 0, 0));
    await room.click('text=✏️ 編輯');
    await room.click('#contact-fixed summary');
    await room.fill('#contact-fixed-3', '閱讀#5');
    await room.fill('#contact-fixed-5', '閱讀#5、週記');
    await room.dispatchEvent('#contact-fixed-3', 'change');
    await expect(room.locator('#contact-input')).toHaveValue('閱讀5');
    await room.click('#modal-contact >> text=儲存');
    await expect.poll(() => cloud.board('main').daily?.contact?.fixed, { timeout: 15000 }).toEqual({ 3: ['閱讀#6'], 5: ['閱讀#6', '週記'] });
    // 週五：接著是 6
    expect(await room.evaluate(() => contactFixedFor(state.daily.contact, '2026-11-27'))).toEqual(['閱讀6', '週記']);
    await room.clock.setFixedTime(new Date(2026, 10, 27, 9, 0, 0));
    await room.click('text=✏️ 編輯');
    await expect(room.locator('#contact-input')).toHaveValue('閱讀6\n週記');
    await room.click('#modal-contact >> text=儲存');
    await room.waitForTimeout(300);
    expect(await room.evaluate(() => state.daily.contact.fixed)).toEqual({ 3: ['閱讀#7'], 5: ['閱讀#7', '週記'] });
    // 回去改週三那份：已經寫的「閱讀5」不會再多帶一個，號碼也不會退回
    await room.click('text=✏️ 編輯');
    await room.fill('#contact-for-date', '2026-11-25');
    await room.dispatchEvent('#contact-for-date', 'change');
    await expect(room.locator('#contact-input')).toHaveValue('閱讀5');
    await room.click('#modal-contact >> text=儲存');
    await room.waitForTimeout(300);
    expect(await room.evaluate(() => state.daily.contact.fixed)).toEqual({ 3: ['閱讀#7'], 5: ['閱讀#7', '週記'] });
    expect(room.errors).toEqual([]);
});

test('舊版的號碼紀錄（前面有星期幾）讀進來還能用', async ({ browser }) => {
    const cloud = createCloud();
    const first = await openEditorAt(browser, cloud, new Date(2026, 10, 27, 9, 0, 0));
    await expect.poll(() => !!cloud.board('main')?.daily, { timeout: 15000 }).toBe(true);
    await first.context().close();
    const board = cloud.board('main');
    board.daily.contact = { ...board.daily.contact, fixed: { 5: ['品德學習單#5'] }, fixedUsed: { '5|品德學習單': { date: '2026-11-27', n: 4 } } };
    const room = await openDevice(browser, cloud);
    await room.clock.setFixedTime(new Date(2026, 10, 27, 9, 0, 0));
    await expect.poll(() => room.evaluate(() => JSON.stringify(state.daily.contact.fixedUsed))).toBe(JSON.stringify({ 品德學習單: { date: '2026-11-27', n: 4 } }));
    expect(await room.evaluate(() => contactFixedFor(state.daily.contact, '2026-11-27'))).toEqual(['品德學習單4']);
    expect(await room.evaluate(() => contactFixedFor(state.daily.contact, '2026-12-04'))).toEqual(['品德學習單5']);
    expect(room.errors).toEqual([]);
});

test('數學預填：數習接下一頁、數練一次 2 頁不跨單元（剩 1 頁併成 3 頁）、八格卷接下一小節、單元寫完有提示', async ({ browser }) => {
    const cloud = createCloud();
    const room = await openEditorAt(browser, cloud, new Date(2026, 10, 24, 9, 0, 0));
    // 設定目前寫到哪
    await room.click('text=✏️ 編輯');
    await room.click('#contact-fixed summary');
    await room.click('#contact-fixed >> text=📚 課本進度設定');
    await expect(room.locator('#modal-books')).toBeVisible();
    await expect(room.locator('#books-shulian')).toHaveValue('U5=31-38\nU6=39-45\nU7=46-52\nU8=53-61\n素養評量挑戰2=62\n學力來挑戰2=63');
    await expect(room.locator('#books-guoxi')).toHaveValue('L7=54\nL8=62\nL9=70\nL10=78\nL11=86\nL12=94\n閱讀階梯二=102');
    await room.fill('#progress-shuxi', '55');
    await room.fill('#progress-shulian', '33');
    await room.fill('#progress-bage', '5-2');
    await room.click('#books-save');
    await expect(room.locator('#modal-books')).toBeHidden();
    await expect(room.locator('#contact-page-hint')).toContainText('數習寫到 P.55');
    await room.waitForTimeout(300); // 編輯視窗打開後會先把游標放在早修任務
    await room.fill('#contact-input', '');
    const box = room.locator('#contact-input');
    await box.pressSequentially('數習');
    await expect(box).toHaveValue('數習P.56–');
    await box.pressSequentially('59\n數練');
    // 數練 34–35 之後 U5 只剩 36–38：這次 34–35
    await expect(box).toHaveValue('數習P.56–59\n數練P.34–35');
    await box.pressSequentially('\n八格卷');
    await expect(box).toHaveValue('數習P.56–59\n數練P.34–35\n八格卷5-3');
    await room.click('#modal-contact >> text=儲存');
    await expect.poll(() => cloud.board('main').daily?.contact?.progress, { timeout: 15000 }).toEqual({
        shuxi: { p: 59, date: '2026-11-24' }, shulian: { p: 35, date: '2026-11-24' }, bage: { u: 5, s: 3, date: '2026-11-24' }
    });
    // 函式直接確認：數練剩 3 頁時併成一次
    expect(await room.evaluate(() => mathAutoText(state.daily.contact, '數練'))).toBe('P.36–38');
    expect(await room.evaluate(() => mathAutoText({ ...state.daily.contact, progress: { shulian: { p: 38, date: '2026-11-24' } } }, '數練'))).toBe('P.39–40');
    expect(await room.evaluate(() => mathAutoText({ ...state.daily.contact, progress: { shulian: { p: 61, date: '2026-11-24' } } }, '數練'))).toBe('P.62');
    expect(await room.evaluate(() => mathAutoText(state.daily.contact, '八格卷'))).toBe('6-1');
    expect(await room.evaluate(() => mathAutoText(state.daily.contact, '數習'))).toBe('P.60–');

    // 隔天：數習和八格卷 U5 都寫完 → 帶入「U5後測卷」，數習進入 U6 → 帶入「U6前測卷」；提示單元寫完
    await room.clock.setFixedTime(new Date(2026, 10, 25, 9, 0, 0));
    await room.click('text=✏️ 編輯');
    await expect(room.locator('#contact-page-hint')).toContainText('數習寫到 P.59（第5單元已寫完）');
    await expect(room.locator('#contact-page-hint')).toContainText('八格卷寫到 5-3（第5單元已寫完）');
    await expect(box).toHaveValue('U5後測卷\nU6前測卷');
    // 老師不要前測卷：刪掉後存，之後就不會再帶入
    await room.fill('#contact-input', 'U5後測卷');
    await room.click('#modal-contact >> text=儲存');
    await expect.poll(() => cloud.board('main').daily?.contact?.mathTests, { timeout: 15000 }).toEqual({ U5後測: 'given', U6前測: 'skipped' });
    await room.clock.setFixedTime(new Date(2026, 10, 26, 9, 0, 0));
    await room.click('text=✏️ 編輯');
    await expect(box).toHaveValue('');
    await room.click('#modal-contact >> text=取消');
    expect(room.errors).toEqual([]);
});

test('課本進度設定可以改表格（下學期換書），格式不對會提醒', async ({ browser }) => {
    const cloud = createCloud();
    const room = await openDevice(browser, cloud);
    await unlockTeacher(room, 'settings');
    await room.click('#settings-books-button');
    await expect(room.locator('#modal-books')).toBeVisible();
    await room.fill('#books-shuxi', 'U1=2-11\nU2=12-23');
    await room.fill('#books-bage', 'U1=2\n亂寫');
    await room.click('#books-save');
    await expect(room.locator('#books-status')).toContainText('亂寫');
    await room.fill('#books-bage', 'U1=2\nU2=3');
    await room.fill('#books-guoxi', 'L1=4\nL2=10');
    await room.click('#books-save');
    await expect(room.locator('#modal-books')).toBeHidden();
    await expect.poll(() => cloud.board('main').daily?.contact?.books?.shuxi, { timeout: 15000 }).toEqual([{ name: 'U1', start: 2, end: 11 }, { name: 'U2', start: 12, end: 23 }]);
    expect(cloud.board('main').daily.contact.books.bage).toEqual({ U1: 2, U2: 3 });
    expect(cloud.board('main').daily.contact.books.guoxi).toEqual([{ name: 'L1', start: 4 }, { name: 'L2', start: 10 }]);
    // 恢復預設
    await room.click('#settings-books-button');
    await room.click('text=↩️ 表格恢復預設');
    await expect(room.locator('#books-shuxi')).toHaveValue('U5=50-59\nU6=60-69\nU7=70-81\nU8=82-95\n綜合練習二=96-101');
    await room.click('#modal-books >> text=取消');
    expect(room.errors).toEqual([]);
});

test('提醒事項：提前幾天開始自動加在聯絡簿最後，可以倒數', async ({ browser }) => {
    const cloud = createCloud();
    const room = await openEditorAt(browser, cloud, new Date(2026, 10, 24, 9, 0, 0));
    await room.click('text=✏️ 編輯');
    await room.fill('#contact-input', '國習P.48');
    await room.click('#contact-reminders-box summary');
    await room.click('#contact-reminder-add');
    const row = room.locator('#contact-reminders .reminder-row').last();
    await row.locator('.reminder-text').fill('畢旅');
    await row.locator('.reminder-date').fill('2026-11-27');
    await row.locator('.reminder-before').fill('3');
    await room.click('#contact-reminder-add');
    const row2 = room.locator('#contact-reminders .reminder-row').last();
    await row2.locator('.reminder-text').fill('帶健保卡');
    await row2.locator('.reminder-date').fill('2026-12-10');
    await row2.locator('.reminder-countdown').uncheck();
    await room.click('#modal-contact >> text=儲存');
    await room.click('#contact-layout-h');
    const lis = room.locator('#contact-body .contact-paper li');
    await expect(lis).toHaveCount(2);
    await expect(lis.nth(1)).toContainText('2.');
    await expect(lis.nth(1)).toContainText('畢旅倒數3天');
    await expect.poll(() => cloud.board('main').daily?.contact?.reminders?.length, { timeout: 15000 }).toBe(2);
    expect(await room.evaluate(() => [reminderItems(state.daily.contact, '2026-11-23'), reminderItems(state.daily.contact, '2026-11-27'), reminderItems(state.daily.contact, '2026-12-10')]))
        .toEqual([[], ['今天畢旅'], ['帶健保卡']]);
    // 收作業不會把提醒當成作業
    const collected = await room.evaluate(() => collectSources().flatMap((src) => src.items));
    expect(collected.join()).not.toContain('畢旅');
    expect(room.errors).toEqual([]);
});

test('發到 BAND：老師看預覽、輸入發布密碼送出，成功後標記今日已發布，不會重複發', async ({ browser }) => {
    const cloud = createCloud();
    const room = await openEditorAt(browser, cloud, new Date(2026, 10, 24, 7, 30, 0));
    const posts = [];
    await room.context().route('https://script.google.com/**', async (route) => {
        const body = JSON.parse(route.request().postData() || '{}');
        posts.push(body);
        const ok = body.password === 'band-secret';
        await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
            body: JSON.stringify(ok ? { ok: true } : { ok: false, error: '發布密碼不對' }) });
    });
    await room.click('text=✏️ 編輯');
    await room.fill('#contact-input', '國習P.48\n*帶水彩');
    await room.click('#modal-contact >> text=儲存');
    await expect.poll(() => cloud.board('main').daily?.contact?.history?.['2026-11-24'], { timeout: 15000 }).toEqual(['國習P.48', '*帶水彩']);
    await expect(room.locator('#contact-body')).toContainText('國習P.48');

    // 學生模式看不到按鈕
    await room.evaluate(() => applyRoleUI('student'));
    await expect(room.locator('#band-publish-btn')).toBeHidden();
    await room.evaluate(() => { startTeacherSession(); applyRoleUI('teacher'); });
    await expect(room.locator('#band-publish-btn')).toHaveText('📣 發到BAND');
    await room.click('#band-publish-btn');
    await expect(room.locator('#modal-band')).toBeVisible();
    await expect(room.locator('#band-content')).toHaveValue('📒 11/24（週二）聯絡簿\n1. 國習P.48\n▲ 帶水彩');
    // 還沒填網址
    await room.fill('#band-password', 'band-secret');
    await room.click('#band-send');
    await expect(room.locator('#band-status')).toContainText('網址');
    await room.fill('#band-url', BAND_URL);
    // 密碼錯
    await room.fill('#band-password', 'wrong');
    await room.click('#band-send');
    await expect(room.locator('#band-status')).toContainText('發布密碼不對');
    // 正確
    await room.fill('#band-password', 'band-secret');
    await room.check('#band-remember');
    await room.click('#band-send');
    await expect(room.locator('#modal-band')).toBeHidden();
    await expect(room.locator('#band-publish-btn')).toHaveText('✅ 今日已發布');
    expect(posts.at(-1)).toEqual({ password: 'band-secret', content: '📒 11/24（週二）聯絡簿\n1. 國習P.48\n▲ 帶水彩', date: '2026-11-24', force: false });
    await expect.poll(() => cloud.board('main').daily?.contact?.bandPosted?.date, { timeout: 15000 }).toBe('2026-11-24');
    expect(cloud.board('main').daily.contact.bandUrl).toBe(BAND_URL);
    // 密碼只記在這台裝置，不會存到雲端
    expect(JSON.stringify(cloud.board('main'))).not.toContain('band-secret');
    expect(await room.evaluate(() => localStorage.getItem('checkpoint_band_password'))).toBe('band-secret');

    // 再按一次：提醒已經發過，沒勾「再發一次」不會送出
    const count = posts.length;
    await room.click('#band-publish-btn');
    await expect(room.locator('#band-already')).toBeVisible();
    await expect(room.locator('#band-password')).toHaveValue('band-secret');
    await room.click('#band-send');
    await expect(room.locator('#band-status')).toContainText('已經發過');
    expect(posts.length).toBe(count);
    await room.check('#band-force');
    await room.click('#band-send');
    await expect(room.locator('#modal-band')).toBeHidden();
    expect(posts.length).toBe(count + 1);
    expect(posts.at(-1).force).toBe(true);
    expect(room.errors).toEqual([]);
});

test('早上提醒發到 BAND：老師登記時還沒發就閃動「今天還沒發」，小幫手看不到，下午 3 點後不提醒', async ({ browser }) => {
    const cloud = createCloud();
    const room = await openEditorAt(browser, cloud, new Date(2026, 10, 24, 7, 30, 0));
    // 還沒設定 BAND：不提醒
    await room.evaluate(() => { startTeacherSession(); applyRoleUI('teacher'); });
    await expect(room.locator('#band-publish-btn')).toHaveText('📣 發到BAND');
    await expect(room.locator('#band-publish-btn')).not.toHaveClass(/band-remind/);
    // 設定好 BAND、今天還沒發：閃動提醒
    await room.evaluate(() => { state.daily = { ...state.daily, contact: { ...state.daily.contact, bandUrl: 'https://script.google.com/macros/s/TEST/exec' } }; renderContact(); });
    await expect(room.locator('#band-publish-btn')).toHaveClass(/band-remind/);
    await expect(room.locator('#band-publish-btn')).toContainText('今天還沒發');
    // 小幫手：看不到按鈕
    await room.evaluate(() => { state.isTeacherUnlocked = false; state.helperEnabled = true; startHelperSession(); applyRoleUI('teacher'); });
    await expect(room.locator('#band-publish-btn')).toBeHidden();
    // 下午 3 點後（聯絡簿換成明天的）：不提醒
    await room.evaluate(() => { startTeacherSession(); applyRoleUI('teacher'); });
    await expect(room.locator('#band-publish-btn')).toHaveClass(/band-remind/);
    await room.clock.setFixedTime(new Date(2026, 10, 24, 15, 5, 0));
    await room.evaluate(() => renderContact());
    await expect(room.locator('#band-publish-btn')).not.toHaveClass(/band-remind/);
    // 發過了：顯示今日已發布
    await room.clock.setFixedTime(new Date(2026, 10, 24, 8, 0, 0));
    await room.evaluate(() => { state.daily = { ...state.daily, contact: { ...state.daily.contact, bandPosted: { date: '2026-11-24', key: '2026-11-24', at: 1 } } }; renderContact(); });
    await expect(room.locator('#band-publish-btn')).toHaveText('✅ 今日已發布');
    expect(room.errors).toEqual([]);
});

test('存過的那天再打開編輯：刪掉的固定作業不會再帶回來；{L-1} 是上一週的課次', async ({ browser }) => {
    const cloud = createCloud();
    // 2026-11-27 是星期五
    const room = await openEditorAt(browser, cloud, new Date(2026, 10, 27, 9, 0, 0));
    await room.click('text=✏️ 編輯');
    await room.click('#contact-fixed summary');
    await room.fill('#contact-lesson', '9');
    await room.fill('#contact-fixed-5', '國習{L}、品德學習單#4、考國{L-1}、週記');
    await room.fill('#contact-input', '');
    await room.dispatchEvent('#contact-fixed-5', 'change');
    await expect(room.locator('#contact-input')).toHaveValue('國習L9\n品德學習單4\n考國L8\n週記');
    // 這週不寫品德學習單和週記
    await room.fill('#contact-input', '國習L9\n考國L8');
    await room.click('#modal-contact >> text=儲存');
    await expect.poll(() => cloud.board('main').daily?.contact?.history?.['2026-11-27'], { timeout: 15000 }).toEqual(['國習L9', '考國L8']);
    // 再打開：照存的內容，不會又多出品德學習單和週記；號碼也沒有往上加
    await room.click('text=✏️ 編輯');
    await expect(room.locator('#contact-input')).toHaveValue('國習L9\n考國L8');
    await expect(room.locator('#contact-fixed-hint')).toContainText('這天已經存過');
    await expect(room.locator('#contact-fixed-5')).toHaveValue('國習{L}、品德學習單#4、考國{L-1}、週記');
    await room.click('#modal-contact >> text=取消');
    // 下週五：L10、考國L9；閱讀階梯那週考 L12
    expect(await room.evaluate(() => contactFixedFor(state.daily.contact, '2026-12-04'))).toEqual(['國習L10', '品德學習單4', '考國L9', '週記']);
    expect(await room.evaluate(() => contactFixedFor(state.daily.contact, '2026-12-25'))).toEqual(['國習閱讀階梯二', '品德學習單4', '考國L12', '週記']);
    expect(room.errors).toEqual([]);
});

test('打完聯絡簿幫忙檢查：前 3 個上課日出過的、頁數重疊的、跟紀錄的頁數或號碼對不上的都會提醒，確認後再按一次儲存', async ({ browser }) => {
    const cloud = createCloud();
    // 2026-12-07 是星期一
    const room = await openEditorAt(browser, cloud, new Date(2026, 11, 7, 9, 0, 0));
    await room.click('text=✏️ 編輯');
    await room.click('#contact-fixed summary');
    await room.fill('#contact-fixed-3', '閱讀#8');
    await room.fill('#contact-input', '數習P.55–57\n國習P.78–79\n乙本L10詞');
    await room.click('#modal-contact >> text=儲存');
    await expect.poll(() => cloud.board('main').daily?.contact?.history?.['2026-12-07'], { timeout: 15000 }).toEqual(['數習P.55–57', '國習P.78–79', '乙本L10詞']);

    // 週三：照紀錄應該是數習 P.58 起、閱讀8
    await room.clock.setFixedTime(new Date(2026, 11, 9, 9, 0, 0));
    await room.click('text=✏️ 編輯');
    await expect(room.locator('#contact-expect')).toContainText('數習 P.58 起');
    await expect(room.locator('#contact-expect')).toContainText('閱讀8');
    await room.waitForTimeout(300);
    await room.fill('#contact-input', '乙本L10詞\n數習P.57–59\n閱讀9\n國語作業');
    await room.dispatchEvent('#contact-input', 'input');
    const warn = room.locator('#contact-repeat-warning');
    await expect(warn).toContainText('「乙本L10詞」12/7 已經出過');
    await expect(warn).toContainText('「數習P.57–59」頁數和 12/7 的「數習P.55–57」重疊');
    await expect(warn).toContainText('「閱讀9」照紀錄應該是「閱讀8」');
    await expect(warn).not.toContainText('國語作業');
    // 第一次按儲存：不存，提醒確認
    await room.click('#modal-contact >> text=儲存');
    await expect(room.locator('#modal-contact')).toBeVisible();
    expect(cloud.board('main').daily.contact.history['2026-12-09']).toBeUndefined();
    // 改對了就不用再確認
    await room.fill('#contact-input', '甲本L11詞\n數習P.58–59\n閱讀8\n國語作業');
    await room.dispatchEvent('#contact-input', 'input');
    await expect(warn).toBeHidden();
    await room.click('#modal-contact >> text=儲存');
    await expect(room.locator('#modal-contact')).toBeHidden();
    await expect.poll(() => cloud.board('main').daily?.contact?.history?.['2026-12-09'], { timeout: 15000 }).toEqual(['甲本L11詞', '數習P.58–59', '閱讀8', '國語作業']);

    // 下週一：上週一的「乙本L10詞」超過 3 個上課日，不算重複
    expect(await room.evaluate(() => contactRepeats(state.daily.contact, '2026-12-14', ['乙本L10詞']))).toEqual([]);
    expect(room.errors).toEqual([]);
});

test('跳著出作業：聯絡簿和早修作業一起記出過的頁，提醒跳過還沒出的頁；補出或按「不用出了」就不再提醒', async ({ browser }) => {
    const cloud = createCloud();
    // 2026-12-07 是星期一
    const room = await openEditorAt(browser, cloud, new Date(2026, 11, 7, 9, 0, 0));
    await room.click('text=✏️ 編輯');
    await room.fill('#contact-input', '數習P.68–73\n甲本P.35、37\n八格8-2');
    await room.check('#task-to-contact');
    await room.fill('#morning-hw-input', '數習P.74-75');
    await room.dispatchEvent('#morning-hw-input', 'input');
    const hint = room.locator('#contact-skip-hint');
    await expect(hint).toContainText('甲本 P.36');
    await expect(hint).not.toContainText('數習');
    await room.click('#modal-contact >> text=儲存');
    await expect.poll(() => cloud.board('main').daily?.contact?.pages, { timeout: 15000 }).toEqual({ '數習': '68-75', '甲本': '35,37' });
    // 早修作業也算進度：打「數習」從 P.76 接下去
    expect(await room.evaluate(() => state.daily.contact.progress.shuxi.p)).toBe(75);

    // 週二：跳過 P.76–79 先出 P.80–83，早修出數練
    await room.clock.setFixedTime(new Date(2026, 11, 8, 9, 0, 0));
    await room.click('text=✏️ 編輯');
    await room.fill('#contact-input', '數習P.80–83');
    await room.dispatchEvent('#contact-input', 'input');
    await expect(hint).toContainText('數習 P.76–79');
    await expect(hint).toContainText('甲本 P.36');
    // 照紀錄應該是 P.76 起，第一次存要確認
    await room.click('#modal-contact >> text=儲存');
    await room.click('#modal-contact >> text=儲存');
    await expect(room.locator('#modal-contact')).toBeHidden();
    await expect.poll(() => cloud.board('main').daily?.contact?.pages?.['數習'], { timeout: 15000 }).toBe('68-75,80-83');

    // 週三：早修補出 P.76–77，還剩 P.78–79；甲本按「不用出了」
    await room.clock.setFixedTime(new Date(2026, 11, 9, 9, 0, 0));
    await room.click('text=✏️ 編輯');
    await room.check('#task-to-contact');
    await room.fill('#morning-hw-input', '數習P.76-77');
    await room.dispatchEvent('#morning-hw-input', 'input');
    await expect(hint).toContainText('數習 P.78–79');
    await expect(hint).not.toContainText('P.76');
    await hint.locator('li', { hasText: '甲本' }).locator('button').click();
    await expect(hint).not.toContainText('甲本');
    await expect.poll(() => cloud.board('main').daily?.contact?.pages?.['甲本'], { timeout: 15000 }).toBe('35-37');

    // 「P.94.-95」這種多一個點的寫法也算頁數
    expect(await room.evaluate(() => pagesOf('數習P.94.-95'))).toEqual({ book: '數習', pages: [94, 95] });
    expect(await room.evaluate(() => updateMathProgress({}, '2026-12-09', ['*早修作業：數習P.94.-95']).progress.shuxi.p)).toBe(95);
    // 把記錄進度那天的「數習P.53-57」改成「數練P.53-57」：數習照前一天的重算（P.89），數練接到 P.59
    expect(await room.evaluate(() => {
        const history = { '2026-12-23': ['數習P.80-87', '*早修作業：數習P.88-89'], '2026-12-24': ['數練P.53-57', '*早修作業：數練P.58-59'] };
        const c = { progress: { shuxi: { p: 57, date: '2026-12-24' }, shulian: { p: 59, date: '2026-12-24' } } };
        const pr = updateMathProgress(c, '2026-12-24', history['2026-12-24'], [], history).progress;
        return [pr.shuxi, pr.shulian];
    })).toEqual([{ p: 89, date: '2026-12-23' }, { p: 59, date: '2026-12-24' }]);
    // 打錯的頁改掉就不算出過
    await room.clock.setFixedTime(new Date(2026, 11, 8, 9, 0, 0));
    expect(await room.evaluate(() => updatePagesDone(state.daily.contact, '2026-12-08', { ...state.daily.contact.history, '2026-12-08': ['數習P.78–79'] })['數習'])).toBe('68-75,78-79');
    expect(room.errors).toEqual([]);
});

test('放假日：預設 12/25、1/1；前一天的作業延到下一個上課日收，可以自己加補假', async ({ browser }) => {
    const cloud = createCloud();
    // 2026-12-24 星期四下午 4 點：寫的是下一個上課日（跳過 12/25 放假）12/28 的作業
    const room = await openEditorAt(browser, cloud, new Date(2026, 11, 24, 16, 0, 0));
    expect(await room.evaluate(() => contactDueDate(state.daily.contact, '2026-12-24'))).toBe('2026-12-28');
    expect(await room.evaluate(() => contactAssignDate(new Date(2026, 11, 24, 16, 0, 0)))).toBe('2026-12-28');
    expect(await room.evaluate(() => contactDueDate(state.daily.contact, '2026-12-31'))).toBe('2027-01-04');
    await room.click('text=✏️ 編輯');
    await expect(room.locator('#contact-for-date')).toHaveValue('2026-12-28');
    await room.fill('#contact-for-date', '2026-12-24');
    await room.dispatchEvent('#contact-for-date', 'change');
    await expect(room.locator('#contact-due-date')).toHaveValue('2026-12-28');
    // 加一天補假 12/28：12/24 的作業改成 12/29 收
    await room.click('#contact-holiday-box summary');
    await expect(room.locator('#contact-holidays')).toHaveValue('12/25、1/1');
    await room.fill('#contact-holidays', '12/25、12/28、1/1');
    await room.dispatchEvent('#contact-holidays', 'change');
    await expect(room.locator('#contact-due-date')).toHaveValue('2026-12-29');
    await expect.poll(() => cloud.board('main').daily?.contact?.holidays, { timeout: 15000 }).toEqual(['2026-12-25', '2026-12-28', '2027-01-01']);
    // 收作業：12/29 早上收 12/24 的
    await room.clock.setFixedTime(new Date(2026, 11, 29, 8, 0, 0));
    await room.evaluate(() => { const d = state.daily; state.daily = { ...d, contact: { ...d.contact, history: { '2026-12-24': ['數習P.90-91'] } } }; });
    expect(await room.evaluate(() => collectSources().map((x) => x.date))).toEqual(['2026-12-24']);
    expect(room.errors).toEqual([]);
});

test('考試行程：前一個上課日的聯絡簿自動帶入「考…」（取代固定作業的考），老師看得到今天考什麼、要印考卷', async ({ browser }) => {
    const cloud = createCloud();
    // 2026-12-21 星期一早上
    const room = await openEditorAt(browser, cloud, new Date(2026, 11, 21, 9, 0, 0));
    await room.click('text=✏️ 編輯');
    await room.click('#contact-fixed summary');
    await room.fill('#contact-fixed-2', '國重L8、考國L7');
    await room.click('#contact-exam-box summary');
    await room.fill('#contact-exams', '12/22 國L7、數U8\n12/23（三） 國L8\n12/24 國L9、數U6\n12/28 國L10、數U7');
    await room.dispatchEvent('#contact-exams', 'change');
    await expect.poll(() => cloud.board('main').daily?.contact?.exams?.map((x) => x.date), { timeout: 15000 }).toEqual(['2026-12-22', '2026-12-23', '2026-12-24', '2026-12-28']);
    await expect(room.locator('#contact-exam-reminder')).toContainText('12/22（二）考 國L7、數U8：記得印 數U8 考卷');
    // 今天（12/21）的聯絡簿帶入「考國L7、數U8」
    await expect(room.locator('#contact-input')).toHaveValue(/考國L7、數U8/);
    // 12/22 的：固定作業的「考國L7」換成考試行程的「考國L8」
    expect(await room.evaluate(() => contactFixedFor(editorContactSettings(), '2026-12-22'))).toEqual(['國重L8', '考國L8']);
    // 12/24 週四的聯絡簿考的是 12/28（12/25 放假）
    expect(await room.evaluate(() => contactFixedFor(state.daily.contact, '2026-12-24'))).toContain('考國L10、數U7');
    // 隔天：今天考、明天要印
    expect(await room.evaluate(() => examReminderText(new Date(2026, 11, 22, 9, 0, 0)))).toBe('📝 今天考：國L7、數U8　🖨️ 12/23（三）考 國L8');
    expect(await room.evaluate(() => examReminderText(new Date(2026, 11, 24, 9, 0, 0)))).toContain('12/28（一）考 國L10、數U7：記得印 數U7 考卷');
    expect(room.errors).toEqual([]);
});

test('課程規劃可以先排好之後幾天的：每天各一份，到那天（或前一天下午 3 點後）教室畫面換上', async ({ browser }) => {
    const cloud = createCloud();
    // 2026-12-21 星期一早上
    const room = await openEditorAt(browser, cloud, new Date(2026, 11, 21, 9, 0, 0));
    await room.click('text=✏️ 編輯');
    await room.fill('#task-input', '3 國語');
    await room.fill('#contact-input', '國習P.10');
    await room.click('#modal-contact >> text=儲存');
    await expect(room.locator('#modal-contact')).toBeHidden();
    // 先排好 12/22 的
    await room.click('text=✏️ 編輯');
    await room.fill('#contact-for-date', '2026-12-22');
    await room.dispatchEvent('#contact-for-date', 'change');
    await expect(room.locator('#task-input')).toHaveValue('');
    await room.fill('#task-input', '1 考國L7\n2 考數U8');
    await room.fill('#contact-input', '國習P.12');
    await room.click('#modal-contact >> text=儲存');
    await expect(room.locator('#modal-contact')).toBeHidden();
    await expect.poll(() => cloud.board('main').daily?.contact?.taskDays?.['2026-12-22'], { timeout: 15000 }).toEqual(['1 考國L7', '2 考數U8']);
    // 今天還是今天的
    await expect(room.locator('#morning-task')).toContainText('國語');
    await expect(room.locator('#morning-task')).not.toContainText('考國L7');
    // 重開編輯：今天的課程規劃還在
    await room.click('text=✏️ 編輯');
    await expect(room.locator('#task-input')).toHaveValue('3 國語');
    await room.click('#modal-contact >> text=取消');
    // 隔天早上換成 12/22 的
    await room.clock.setFixedTime(new Date(2026, 11, 22, 8, 0, 0));
    await room.evaluate(() => renderContact());
    await expect(room.locator('#morning-task')).toContainText('考國L7');
    await expect(room.locator('#morning-task')).toContainText('第2節');
    expect(room.errors).toEqual([]);
});

test('課程規劃寫「08:35 …」「待辦 …」照寫的顯示不算節次；提醒事項當天（不提前）就只放那天的聯絡簿', async ({ browser }) => {
    const cloud = createCloud();
    // 2027-01-08 星期五早上
    const room = await openEditorAt(browser, cloud, new Date(2027, 0, 8, 8, 0, 0));
    await room.evaluate(() => {
        const d = state.daily;
        state.daily = { ...d, contact: { ...d.contact, tasks: ['08:35 畢旅行前提醒', '國語', '待辦：發行李清單', '數學'],
            reminders: [{ text: '作文簿訂正完', date: '2027-01-07', before: 0, countdown: false }, { text: '畢旅', date: '2027-01-11', before: 3, countdown: true }] } };
        renderContact();
    });
    const task = room.locator('#morning-task');
    await expect(task).toContainText('08:35');
    await expect(task).toContainText('待辦');
    await expect(task.locator('li')).toHaveText(['08:35畢旅行前提醒', '第1節國語', '待辦發行李清單', '第2節數學']);
    expect(await room.evaluate(() => ['2027-01-06', '2027-01-07', '2027-01-08', '2027-01-11'].map((k) => reminderItems(state.daily.contact, k))))
        .toEqual([[], ['作文簿訂正完'], ['畢旅倒數3天'], ['今天畢旅']]);
    expect(room.errors).toEqual([]);
});

test('家長頁看得到最近 3 天的聯絡簿，可以點日期切換；下午 3 點後換成明天那份', async ({ browser }) => {
    const cloud = createCloud();
    // 2026-12-10 星期四早上
    const room = await openEditorAt(browser, cloud, new Date(2026, 11, 10, 9, 0, 0));
    const code = await room.evaluate(() => state.students.find((s) => s.id === 5).parentCode);
    await room.evaluate(() => {
        const d = state.daily;
        state.daily = { ...d, contact: { ...d.contact, history: {
            '2026-12-07': ['國習P.70–71'], '2026-12-08': ['數習P.55–57', '*帶水彩'], '2026-12-09': ['閱讀8'],
            '2026-12-10': ['國重L10', '考國L9'], '2026-12-11': ['週記']
        } } };
        syncDaily(true);
    });
    await expect.poll(() => cloud.view(code)?.contact?.days?.map((d) => d.date), { timeout: 20000 }).toEqual(['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11']);
    // 家長查詢資料還是 6 欄以內
    expect(Object.keys(cloud.view(code)).length).toBeLessThanOrEqual(6);

    const parent = await openDevice(browser, cloud, { query: '?p=' + code, viewport: { width: 390, height: 844 } });
    await parent.clock.setFixedTime(new Date(2026, 11, 10, 9, 0, 0));
    await parent.reload();
    const box = parent.locator('#parent-contact');
    await expect(box).toBeVisible({ timeout: 20000 });
    // 手機一打開先看聯絡簿；點缺交再點回來
    await expect(parent.locator('#parent-tab-contact')).toBeVisible();
    await parent.click('#parent-tab-missing');
    await expect(box).toBeHidden();
    await expect(parent.locator('#parent-tab-empty')).toHaveText('沒有缺交 🎉');
    await parent.click('#parent-tab-contact');
    await expect(box).toBeVisible();
    // 最近 3 天：12/8、12/9、12/10（明天的還不顯示），預設今天
    await expect(parent.locator('#parent-contact-days button')).toHaveText(['12/8（二）', '12/9（三）', '12/10（四）']);
    await expect(parent.locator('#parent-contact-list')).toContainText('1.國重L10');
    await expect(parent.locator('#parent-contact-list')).toContainText('2.考國L9');
    await parent.click('#parent-contact-days button:has-text("12/8")');
    await expect(parent.locator('#parent-contact-list')).toContainText('數習P.55–57');
    await expect(parent.locator('#parent-contact-list')).toContainText('▲帶水彩');
    // 下午 3 點後：換成明天那份
    await parent.clock.setFixedTime(new Date(2026, 11, 10, 15, 30, 0));
    await parent.reload();
    await expect(parent.locator('#parent-contact-days button')).toHaveText(['12/9（三）', '12/10（四）', '12/11（五）']);
    await expect(parent.locator('#parent-contact-list')).toContainText('週記');
    expect(parent.errors).toEqual([]);
});
