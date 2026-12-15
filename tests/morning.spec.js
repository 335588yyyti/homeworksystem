// 早自習：到校打卡、課程規劃（原早修任務）、聯絡簿（直式／橫式）、家長頁到教室時間
const { test, expect } = require('@playwright/test');
const { createCloud, openDevice, unlockTeacher } = require('./helpers');

// 開啟早自習，並等這次存檔送到雲端、再傳回來（免得舊的雲端資料晚到，蓋掉接下來的修改）
async function enableMorning(room) {
    const before = room.writes.length;
    await room.evaluate(() => setMorningEnabled(true));
    await expect.poll(() => room.writes.length > before, { timeout: 15000 }).toBe(true);
    await room.waitForTimeout(400);
}

test('早自習預設關閉；打開後學生點座號打卡、老師可切換已到／請假、其他裝置同步', async ({ browser }) => {
    test.setTimeout(120000);
    const cloud = createCloud();
    const room = await openDevice(browser, cloud);
    const phone = await openDevice(browser, cloud);
    await expect(room.locator('#tab-morning')).toBeHidden();

    await unlockTeacher(room, 'settings');
    await room.check('#morning-enabled');
    await expect(room.locator('#tab-morning')).toBeVisible();
    await expect.poll(() => cloud.board('main').daily?.enabled, { timeout: 15000 }).toBe(true);
    await expect(phone.locator('#tab-morning')).toBeVisible({ timeout: 15000 });

    // 學生身分點座號：記下時間，再點一次不會取消
    await room.evaluate(() => { lockTeacherSession(); switchTab('morning', true); });
    await room.click('#arrive-1');
    await expect(room.locator('#arrive-1')).toContainText(/\d\d:\d\d/);
    await expect(room.locator('#arrive-count')).toContainText('1');
    await room.click('#arrive-1');
    await expect(room.locator('#arrive-1')).toContainText(/\d\d:\d\d/);
    await expect.poll(() => cloud.board('main').daily?.arrive?.['1'], { timeout: 15000 }).toMatch(/^\d\d:\d\d$/);
    await phone.click('#tab-morning');
    await expect(phone.locator('#arrive-1')).toContainText(/\d\d:\d\d/, { timeout: 15000 });

    // 老師：未到 → 已到 → 請假 → 未到
    await unlockTeacher(room, 'morning');
    await room.evaluate(() => applyRoleUI('teacher'));
    await room.click('#arrive-2');
    await expect(room.locator('#arrive-2')).toContainText(/\d\d:\d\d/);
    await room.click('#arrive-2');
    await expect(room.locator('#arrive-2')).toContainText('請假');
    await room.click('#arrive-2');
    await expect(room.locator('#arrive-2')).toContainText('未到');
    expect(room.errors).toEqual([]);
    expect(phone.errors).toEqual([]);
});

test('聯絡簿：老師編輯後直式一項一欄、可切換橫式，另一台也看到', async ({ browser }) => {
    test.setTimeout(120000);
    const cloud = createCloud();
    const room = await openDevice(browser, cloud);
    const phone = await openDevice(browser, cloud, { viewport: { width: 390, height: 844 } });
    await enableMorning(room);
    await unlockTeacher(room, 'morning');
    await room.click('text=✏️ 編輯');
    await room.fill('#task-input', '訂正國卷 L.3\n英習 P.13');
    await room.fill('#contact-input', '國習 P.48、P.49\n\n數習 P.13\n帶水彩用具');
    await room.click('#modal-contact >> text=儲存');
    await expect(room.locator('#contact-body .contact-col')).toHaveCount(3);
    await expect(room.locator('#contact-body .contact-col').first()).toContainText('國習');
    await expect(room.locator('#morning-task li')).toHaveText(['第1節訂正國卷 L.3', '第2節英習 P.13']);
    // 早修任務緊靠在聯絡簿左邊，中間只有可以拖曳的分隔線
    const gap = await room.evaluate(() => document.querySelector('#contact-body .contact-paper').getBoundingClientRect().left
        - document.getElementById('morning-task').getBoundingClientRect().right);
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThan(40);

    // 直式每個字都在自己那一欄裡，不會超出也不會疊在一起
    const problems = await room.evaluate(() => {
        let bad = 0;
        document.querySelectorAll('#contact-body .contact-col').forEach(col => {
            const c = col.getBoundingClientRect();
            col.querySelectorAll('.txt').forEach(line => {
                let prevBottom = -Infinity;
                line.querySelectorAll(':scope > span').forEach(s => {
                    const r = s.getBoundingClientRect();
                    if (r.left < c.left - 1 || r.right > c.right + 1 || r.bottom > c.bottom + 1 || r.top < prevBottom - 1) bad++;
                    prevBottom = r.bottom;
                });
            });
        });
        return bad;
    });
    expect(problems).toBe(0);

    await room.click('#contact-layout-h');
    await expect(room.locator('#contact-body .contact-paper li')).toHaveCount(3);
    await expect.poll(() => cloud.board('main').daily?.contact?.layout, { timeout: 15000 }).toBe('h');
    expect(cloud.board('main').daily.contact.items).toEqual(['國習 P.48、P.49', '數習 P.13', '帶水彩用具']);
    expect(cloud.board('main').daily.contact.tasks).toEqual(['訂正國卷 L.3', '英習 P.13']);

    await phone.click('#tab-morning');
    await expect(phone.locator('#contact-body .contact-paper li')).toHaveCount(3, { timeout: 15000 });
    await expect(phone.locator('#morning-task li')).toHaveCount(2);
    expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    expect(room.errors).toEqual([]);
    expect(phone.errors).toEqual([]);
});

test('家長頁的到教室時間：遲到時間以前顯示「幾點後更新」，到了才統一更新；遲到、請假也會顯示', async ({ browser }) => {
    test.setTimeout(120000);
    const cloud = createCloud();
    const room = await openDevice(browser, cloud);
    const [code1, code2] = await room.evaluate(() => [1, 2].map(id => state.students.find((s) => s.id === id).parentCode));
    const parent = await openDevice(browser, cloud, { query: '?p=' + code1, viewport: { width: 390, height: 844 } });
    await expect(parent.locator('#parent-result-box')).toBeVisible();
    await expect(parent.locator('#parent-arrive')).toBeHidden();
    expect(await room.evaluate(() => state.daily.deadline)).toBe('08:00');

    // 還沒到遲到時間：打卡不會馬上寫到家長頁
    await room.evaluate(() => { state.daily.deadline = '23:59'; setMorningEnabled(true); switchTab('morning', true); });
    await expect(parent.locator('#parent-arrive')).toContainText('23:59後更新', { timeout: 20000 });
    const viewWrites = () => room.writes.filter((p) => p.includes('parent_views')).length;
    await room.evaluate(() => { tapArrival(1); tapArrival(2); syncDaily(true); });
    await expect.poll(() => cloud.board('main').daily?.arrive?.['1'], { timeout: 15000 }).toMatch(/^\d\d:\d\d$/);
    // 先等開啟早自習時的那一次上傳結束（電腦較慢時會晚一點）
    let previous = -1;
    await expect.poll(() => { const now = viewWrites(); const settled = now === previous; previous = now; return settled; }, { intervals: [3000], timeout: 30000 }).toBe(true);
    const before = viewWrites();
    await room.waitForTimeout(3500);
    expect(viewWrites()).toBe(before);
    await expect(parent.locator('#parent-arrive')).toContainText('23:59後更新');

    // 到了遲到時間（這裡把時間改成 00:00 來模擬）：全班一起更新
    await room.evaluate(() => {
        state.daily.deadline = '00:00';
        state.daily.arrive = { 1: '00:00', 2: '07:30' };
        state.daily.leave = [3];
        scheduleParentPublish();
    });
    await expect(parent.locator('#parent-arrive')).toContainText('到校：00:00 ✨', { timeout: 20000 });
    await expect.poll(() => cloud.view(code2)?.today?.arrived, { timeout: 15000 }).toMatch(/ 00:00 07:30$/);
    const parent2 = await openDevice(browser, cloud, { query: '?p=' + code2, viewport: { width: 390, height: 844 } });
    await expect(parent2.locator('#parent-arrive')).toContainText('07:30 遲到');
    expect(Object.keys(cloud.view(code1)).length).toBeLessThanOrEqual(6);
    expect(room.errors).toEqual([]);
    expect(parent.errors).toEqual([]);
});

test('隔天遲到時間以前，家長頁的內容和前一天一樣（不會多寫雲端），學生打卡也不會改到', async ({ browser }) => {
    const cloud = createCloud();
    const room = await openDevice(browser, cloud);
    const result = await room.evaluate(() => {
        state.daily = { ...defaultDaily(), enabled: true, deadline: '23:59', date: '2000-01-01', arrive: { 1: '07:50' }, leave: [2] };
        const before = [1, 2, 3].map(arrivedText);
        tapArrival(1);
        const after = [1, 2, 3].map(arrivedText);
        return { before, after, prev: state.daily.prev, today: state.daily.date === todayKey() };
    });
    expect(result.before).toEqual(['2000-01-01 23:59 07:50', '2000-01-01 23:59 請假', '2000-01-01 23:59 未到']);
    expect(result.after).toEqual(result.before);
    expect(result.prev).toEqual({ date: '2000-01-01', arrive: { 1: '07:50' }, leave: [2] });
    expect(result.today).toBe(true);
});

test('早修任務和聯絡簿中間的線可以拖曳，這台電腦會記住；自己打的編號不會重複；字會放大填滿', async ({ browser }) => {
    const cloud = createCloud();
    const room = await openDevice(browser, cloud, { viewport: { width: 1536, height: 730 } });
    await enableMorning(room);
    await unlockTeacher(room, 'morning');
    await room.click('text=✏️ 編輯');
    await room.fill('#task-input', '完成訂正');
    await room.fill('#contact-input', '1.國卷L5\n2、字詞單L6\n數練p.28');
    await room.click('#modal-contact >> text=儲存');
    await room.click('#contact-layout-h');
    await expect(room.locator('#contact-body .contact-paper li').first()).toHaveText(/^\s*1\.\s*國卷L5\s*$/);
    await expect(room.locator('#contact-body .contact-paper li').nth(1)).toHaveText(/^\s*2\.\s*字詞單L6\s*$/);
    // 橫式的字比原本的固定大小（36px）大
    expect(parseFloat(await room.locator('#contact-body .contact-list').evaluate((el) => getComputedStyle(el).fontSize))).toBeGreaterThan(36);

    const noteWidth = () => room.locator('#morning-task').evaluate((el) => el.getBoundingClientRect().width);
    const before = await noteWidth();
    const bar = await room.locator('.contact-split').boundingBox();
    const wrap = await room.locator('#contact-wrap').boundingBox();
    await room.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2);
    await room.mouse.down();
    await room.mouse.move(wrap.x + wrap.width * 0.25, bar.y + bar.height / 2, { steps: 5 });
    await room.mouse.up();
    const after = await noteWidth();
    expect(after).toBeLessThan(before - 50);
    expect(await room.evaluate(() => localStorage.getItem('checkpoint_morning_split'))).toBe('0.25');

    // 重新畫一次（例如換頁回來）還是同樣的寬度
    await room.evaluate(() => { switchTab('dashboard', true); switchTab('morning', true); });
    expect(Math.abs(await noteWidth() - after)).toBeLessThan(5);
    expect(room.errors).toEqual([]);
});

test('早修任務也可以切換直式，另一台跟著變，格子不會超出便利貼', async ({ browser }) => {
    const cloud = createCloud();
    const room = await openDevice(browser, cloud, { viewport: { width: 1920, height: 1080 } });
    const other = await openDevice(browser, cloud);
    await enableMorning(room);
    await unlockTeacher(room, 'morning');
    await room.click('text=✏️ 編輯');
    await room.fill('#task-input', '打卡，8：00換成訂正頁面\n完成訂正\n完成訂正的人，整理考卷\n都好了請複習國L5第一節要考');
    await room.fill('#contact-input', '國卷L5\n字詞單L6');
    await room.click('#modal-contact >> text=儲存');
    await expect(room.locator('#morning-task .task-list li')).toHaveCount(4);
    await room.click('#task-layout-v');
    await expect(room.locator('#morning-task .contact-col')).toHaveCount(4);
    await expect(room.locator('#morning-task .task-list')).toHaveCount(0);
    const box = await room.locator('.task-cols-box').evaluate((el) => [el.scrollWidth, el.clientWidth]);
    expect(box[0]).toBeLessThanOrEqual(box[1] + 1);
    await expect.poll(() => cloud.board('main').daily?.contact?.taskLayout, { timeout: 15000 }).toBe('v');
    await other.click('#tab-morning');
    await expect(other.locator('#morning-task .contact-col')).toHaveCount(4, { timeout: 15000 });
    // 換回橫式
    await room.click('#task-layout-h');
    await expect(room.locator('#morning-task .task-list li')).toHaveCount(4);
    expect(room.errors).toEqual([]);
    expect(other.errors).toEqual([]);
});

test('早修任務・聯絡簿的標題每天顯示今天的日期；內容是前幾天的作業會小字提醒', async ({ browser }) => {
    const cloud = createCloud();
    const room = await openDevice(browser, cloud);
    // 固定在上課日早上：下午三點以後標題會換成明天的日期
    await room.clock.setFixedTime(new Date(2026, 10, 2, 10, 0, 0));
    await enableMorning(room);
    await unlockTeacher(room, 'morning');
    await room.click('text=✏️ 編輯');
    await room.fill('#contact-input', '國卷L5');
    await room.click('#modal-contact >> text=儲存');
    const today = await room.evaluate(() => { const d = new Date(); return `（${d.getMonth() + 1}/${d.getDate()}）`; });
    await expect(room.locator('#contact-date')).toHaveText(today);
    // 模擬內容是前一天寫的（先等剛才的儲存回到雲端，免得被它蓋掉）
    await expect.poll(() => cloud.board('main').daily?.contact?.items, { timeout: 15000 }).toEqual(['國卷L5']);
    await room.evaluate(() => { state.daily.contact.history = { '2000-01-02': ['國卷L5'] }; syncDaily(true); renderContact(); });
    await expect(room.locator('#contact-date')).toContainText(today);
    await expect(room.locator('#contact-date')).toContainText('這是 1/2 的作業');
    expect(room.errors).toEqual([]);
});

test('編輯聯絡簿打到一半：點到旁邊不會關掉；視窗被關掉或重新整理後，打好的內容會拿回來', async ({ browser }) => {
    const cloud = createCloud();
    const room = await openDevice(browser, cloud);
    await enableMorning(room);
    const { unlockTeacher } = require('./helpers');
    await unlockTeacher(room, 'morning');
    await room.click('text=✏️ 編輯');
    await room.fill('#contact-input', '國卷L6\n甲本P.16-18');
    // 在輸入框裡按下、滑到視窗外面才放開（觸控螢幕常發生）：不會關掉
    const box = await room.locator('#contact-input').boundingBox();
    await room.mouse.move(box.x + 20, box.y + 10);
    await room.mouse.down();
    await room.mouse.move(5, 5, { steps: 3 });
    await room.mouse.up();
    await expect(room.locator('#modal-contact')).toBeVisible();

    // 重新整理網頁（例如不小心關掉）：再打開編輯，內容還在
    await room.reload();
    await room.waitForFunction(() => document.getElementById('cloud-sync-status')?.textContent.includes('已連線'));
    await unlockTeacher(room, 'morning');
    await room.click('text=✏️ 編輯');
    await expect(room.locator('#contact-input')).toHaveValue('國卷L6\n甲本P.16-18');
    await room.click('#modal-contact >> text=儲存');
    // 儲存後草稿清掉
    expect(await room.evaluate(() => localStorage.getItem('checkpoint_contact_draft'))).toBeNull();
    expect(room.errors).toEqual([]);
});

test('聯絡簿可以選哪天的作業、哪天收，也能先打好之後幾天的；到那天教室畫面自動換上', async ({ browser }) => {
    const cloud = createCloud();
    const room = await openDevice(browser, cloud);
    // 固定在上課日早上：時間剛好跨過下午 3 點時，預設的作業日期會換成下一個上課日
    await room.clock.setFixedTime(new Date(2026, 10, 2, 10, 0, 0));
    await enableMorning(room);
    await unlockTeacher(room, 'morning');
    await room.click('text=✏️ 編輯');
    const cur = await room.inputValue('#contact-for-date');
    expect(cur).toBe(await room.evaluate(() => contactAssignDate(new Date())));
    await room.fill('#contact-input', '國習P.48');
    await room.click('#modal-contact >> text=儲存');
    await expect(room.locator('#contact-body')).toContainText('國習');

    // 先打好下一份，改成隔兩個上課日才收
    const [next, due] = await room.evaluate((k) => {
        const n = nextSchoolDay(fromDateKey(k));
        return [toDateInputValue(n), toDateInputValue(nextSchoolDay(nextSchoolDay(n)))];
    }, cur);
    await room.click('text=✏️ 編輯');
    await room.fill('#contact-for-date', next);
    await room.dispatchEvent('#contact-for-date', 'change');
    await expect(room.locator('#contact-input')).toHaveValue('');
    await expect(room.locator('#contact-copy-prev')).toBeVisible();
    await room.fill('#contact-input', '數習P.13');
    await room.fill('#contact-due-date', due);
    await room.click('#modal-contact >> text=儲存');
    // 教室畫面還是現在這份
    await expect(room.locator('#contact-body')).toContainText('國習');
    await expect(room.locator('#contact-body')).not.toContainText('數習');
    await expect.poll(() => cloud.board('main').daily?.contact?.history?.[next], { timeout: 15000 }).toEqual(['數習P.13']);
    expect(cloud.board('main').daily.contact.due).toEqual({ [next]: due });
    // 到了那天：顯示先打好的那份
    expect(await room.evaluate((k) => contactShown(state.daily.contact, new Date(fromDateKey(k).getTime() + 9 * 3600000)).items, next)).toEqual(['數習P.13']);

    // 重新打開編輯：選回那天就看到打好的內容和收作業日期
    await room.click('text=✏️ 編輯');
    await expect(room.locator('#contact-input')).toHaveValue('國習P.48');
    await room.fill('#contact-for-date', next);
    await room.dispatchEvent('#contact-for-date', 'change');
    await expect(room.locator('#contact-input')).toHaveValue('數習P.13');
    await expect(room.locator('#contact-due-date')).toHaveValue(due);
    expect(room.errors).toEqual([]);
});

test('下午 3 點後存的是下一個上課日的聯絡簿：標題寫那天的日期和「明天的作業」，不會像是今天的', async ({ browser }) => {
    const room = await openDevice(browser, createCloud());
    await room.clock.setFixedTime(new Date(2026, 10, 2, 16, 0, 0)); // 週一下午 4 點
    await enableMorning(room);
    await unlockTeacher(room, 'morning');
    await room.click('text=✏️ 編輯');
    await expect(room.locator('#contact-for-date')).toHaveValue('2026-11-03');
    await room.fill('#contact-input', '數習P.20');
    await room.click('#modal-contact >> text=儲存');
    await expect(room.locator('#contact-body')).toContainText('數習');
    await expect(room.locator('#contact-date')).toContainText('11/3 週二');
    await expect(room.locator('#contact-date')).toContainText('明天的作業');
    expect(room.errors).toEqual([]);
});

test('聯絡簿標題可以挑要顯示哪一天：下午 3 點後也能先顯示今天的，隔天恢復自動', async ({ browser }) => {
    test.setTimeout(180000); // GitHub 的測試電腦很忙時，開裝置、等雲端就要很久
    const cloud = createCloud();
    const room = await openDevice(browser, cloud);
    await room.clock.setFixedTime(new Date(2026, 10, 2, 16, 0, 0)); // 週一下午 4 點
    await enableMorning(room);
    await unlockTeacher(room, 'morning');
    await room.evaluate(() => {
        state.daily = { ...state.daily, contact: { ...state.daily.contact, history: { '2026-11-02': ['國習P.48'], '2026-11-03': ['數習P.20'] } } };
        syncDaily(true);
        renderContact();
    });
    // 自動：下午 3 點後顯示明天的
    const pick = room.locator('#contact-day-pick');
    await expect(pick).toHaveValue('2026-11-03');
    await expect(room.locator('#contact-body')).toContainText('數習');
    // 老師挑今天的
    await pick.selectOption('2026-11-02');
    await expect(room.locator('#contact-body')).toContainText('國習');
    // 直式每一欄的字也換成今天的
    await expect(room.locator('#contact-body .contact-paper .txt-wrap').first()).toContainText('國');
    await expect.poll(() => cloud.board('main').daily?.contact?.pick?.key, { timeout: 15000 }).toBe('2026-11-02');
    // 隔天就恢復自動
    await room.clock.setFixedTime(new Date(2026, 10, 3, 8, 0, 0));
    await room.evaluate(() => renderContact());
    await expect(room.locator('#contact-day-pick')).toHaveValue('2026-11-03');
    expect(room.errors).toEqual([]);
});

test('早自習頁開著過夜：半夜不換，早上 6 點才換日，而且只重畫一次', async ({ browser }) => {
    const room = await openDevice(browser, createCloud());
    await room.clock.setFixedTime(new Date(2026, 10, 2, 23, 59, 58));
    await enableMorning(room);
    await unlockTeacher(room, 'morning');
    await room.evaluate(() => { window.__renders = 0; const orig = renderMorning; window.renderMorning = () => { window.__renders++; orig(); }; });
    // 過了半夜：還不換
    await room.clock.setFixedTime(new Date(2026, 10, 3, 0, 0, 5));
    await room.waitForTimeout(2500);
    expect(await room.evaluate(() => window.__renders)).toBe(0);
    // 早上 6 點：換成新的一天
    await room.clock.setFixedTime(new Date(2026, 10, 3, 6, 0, 5));
    await expect(room.locator('#morning-date')).toContainText('11月3日', { timeout: 15000 });
    expect(await room.evaluate(() => window.__renders)).toBeLessThan(3);
    expect(room.errors).toEqual([]);
});

test('聯絡簿的說明（寫了「不用抄」或開頭打 *）不編號、字小一點；收作業也不會列出來', async ({ browser }) => {
    const room = await openDevice(browser, createCloud());
    await enableMorning(room);
    await unlockTeacher(room, 'morning');
    await room.click('text=✏️ 編輯');
    const long = '週記說明（不用抄）：開學至今你觀察到為了班級主動付出的人，他的具體行為，並表達你的感謝';
    await room.fill('#contact-input', `週記:感恩的心\n${long}\n品德學習單\n*明天穿運動服`);
    await room.click('#modal-contact >> text=儲存');
    await room.click('#contact-layout-h');
    const lis = room.locator('#contact-body .contact-paper li');
    await expect(lis).toHaveCount(4);
    await expect(lis.nth(0)).toContainText('1.');
    await expect(lis.nth(1)).toHaveClass(/contact-note/);
    await expect(lis.nth(1)).toContainText('並表達你的感謝'); // 長的說明在同一行，不會被切斷
    await expect(lis.nth(2)).toContainText('2.');
    await expect(lis.nth(3)).toHaveClass(/contact-note/);
    await expect(lis.nth(3)).not.toContainText('*');
    await expect(lis.nth(3)).toContainText('▲'); // 開頭打 * 的：需要提醒的人再抄，前面畫三角形
    await expect(lis.nth(1)).not.toContainText('▲');
    // 直式：說明那一欄寫 ※、* 那一欄畫 ▲，都不佔號碼
    await room.click('#contact-layout-v');
    await expect(room.locator('#contact-body .contact-paper .contact-col .num')).toHaveText(['1', '※', '2', '▲']);
    // 收作業不列說明
    const rows = await room.evaluate(() => contactShown(state.daily.contact).items.map((t) => parseContactLine(t, collectBases())).filter(Boolean).map((r) => r.base));
    expect(rows).toEqual(['週記:感恩的心', '品德學習單']);
    expect(room.errors).toEqual([]);
});

test('聯絡簿橫式：太長的一項自己把字縮小，擠在同一行', async ({ browser }) => {
    const room = await openDevice(browser, createCloud(), { viewport: { width: 1366, height: 768 } });
    await enableMorning(room);
    await unlockTeacher(room, 'morning');
    await room.click('text=✏️ 編輯');
    await room.fill('#contact-input', '週記：期中考反思+期末考自我複習計畫表\n考L7聽考');
    await room.click('#modal-contact >> text=儲存');
    await room.click('#contact-layout-h');
    await expect(room.locator('#contact-body .contact-list li')).toHaveCount(2, { timeout: 15000 });
    await expect.poll(() => room.evaluate(() => {
        const [a, b] = [...document.querySelectorAll('#contact-body .contact-list li > span:last-child')];
        const lineH = (el) => parseFloat(getComputedStyle(el).fontSize) * 1.6;
        return a.getBoundingClientRect().height < lineH(a) && parseFloat(getComputedStyle(a).fontSize) < parseFloat(getComputedStyle(b).fontSize);
    })).toBe(true);
    expect(room.errors).toEqual([]);
});

test('聯絡簿每週固定作業：打那天的聯絡簿時自動帶入，可以改寫或刪掉，收作業照存的內容', async ({ browser }) => {
    const cloud = createCloud();
    const room = await openDevice(browser, cloud, { viewport: { width: 1366, height: 768 } });
    // 2026-11-10 是星期二，早上
    await room.clock.setFixedTime(new Date(2026, 10, 10, 9, 0, 0));
    await enableMorning(room);
    await unlockTeacher(room, 'morning');
    await room.click('text=✏️ 編輯');
    await expect(room.locator('#contact-for-date')).toHaveValue('2026-11-10');
    await room.fill('#contact-input', '國習P.48\n*帶水彩');
    await room.click('#contact-fixed summary');
    await room.fill('#contact-fixed-2', '英、完成書法作業');
    await room.dispatchEvent('#contact-fixed-2', 'change');
    // 帶進聯絡簿內容：放在作業最後、* 提醒之前
    await expect(room.locator('#contact-input')).toHaveValue('國習P.48\n英\n完成書法作業\n*帶水彩');
    await expect(room.locator('#contact-fixed-hint')).toContainText('已帶入週二固定作業：英、完成書法作業');
    // 老師把「英」改成今天的內容
    await room.fill('#contact-input', '國習P.48\n英U3句子英*2 中*1\n完成書法作業\n*帶水彩');
    await room.click('#modal-contact >> text=儲存');
    await room.click('#contact-layout-h');
    const lis = room.locator('#contact-body .contact-paper li');
    await expect(lis).toHaveCount(4);
    await expect(lis.nth(1)).toContainText('英U3句子');
    await expect(lis.nth(2)).toContainText('完成書法作業');
    await expect.poll(() => cloud.board('main').daily?.contact?.fixed, { timeout: 15000 }).toEqual({ 2: ['英', '完成書法作業'] });
    // 再打開編輯：改寫過的「英U3…」不會再多帶一個「英」
    await room.click('text=✏️ 編輯');
    await expect(room.locator('#contact-input')).toHaveValue('國習P.48\n英U3句子英*2 中*1\n完成書法作業\n*帶水彩');
    await expect(room.locator('#contact-fixed-2')).toHaveValue('英、完成書法作業');
    // 那天不用：刪掉後存起來，教室畫面就不會出現
    await room.fill('#contact-input', '國習P.48');
    await room.click('#modal-contact >> text=儲存');
    await expect(lis).toHaveCount(1);
    // 週三沒有固定作業
    expect(await room.evaluate(() => contactItemsFor(state.daily.contact, '2026-11-11', ['數習']))).toEqual(['數習']);
    expect(room.errors).toEqual([]);
});

test('每週固定作業的「#數字」：那天有用到下次加 1，那週刪掉沒用就不加', async ({ browser }) => {
    const cloud = createCloud();
    const room = await openDevice(browser, cloud, { viewport: { width: 1366, height: 768 } });
    // 2026-11-27 是星期五，早上
    await room.clock.setFixedTime(new Date(2026, 10, 27, 9, 0, 0));
    await enableMorning(room);
    await unlockTeacher(room, 'morning');
    await room.click('text=✏️ 編輯');
    await room.click('#contact-fixed summary');
    await room.fill('#contact-fixed-5', '品德學習單#4、英');
    await room.dispatchEvent('#contact-fixed-5', 'change');
    await expect(room.locator('#contact-input')).toHaveValue('品德學習單4\n英');
    await room.click('#modal-contact >> text=儲存');
    await expect(room.locator('#contact-body')).toContainText('品德學習單4');
    await expect.poll(() => cloud.board('main').daily?.contact?.fixed?.[5], { timeout: 15000 }).toEqual(['品德學習單#5', '英']);
    // 同一天再打開、再存：還是 4，不會一直加
    await room.click('text=✏️ 編輯');
    await expect(room.locator('#contact-input')).toHaveValue('品德學習單4\n英');
    await expect(room.locator('#contact-fixed-5')).toHaveValue('品德學習單#5、英');
    await room.click('#modal-contact >> text=儲存');
    await room.waitForTimeout(500);
    expect(await room.evaluate(() => state.daily.contact.fixed[5])).toEqual(['品德學習單#5', '英']);

    // 下週五（12/4）：帶入 5；那週沒發，刪掉後儲存 → 號碼不加
    await room.clock.setFixedTime(new Date(2026, 11, 4, 9, 0, 0));
    await room.click('text=✏️ 編輯');
    await expect(room.locator('#contact-input')).toHaveValue('品德學習單5\n英');
    await room.fill('#contact-input', '英');
    await room.click('#modal-contact >> text=儲存');
    await room.waitForTimeout(500);
    expect(await room.evaluate(() => state.daily.contact.fixed[5])).toEqual(['品德學習單#5', '英']);

    // 再下週五（12/11）：還是 5
    await room.clock.setFixedTime(new Date(2026, 11, 11, 9, 0, 0));
    await room.click('text=✏️ 編輯');
    await expect(room.locator('#contact-input')).toHaveValue('品德學習單5\n英');
    // 老師自己改成 6（例如補發）：存起來後下次是 7
    await room.fill('#contact-input', '品德學習單6\n英');
    // 跟紀錄不一樣：先提醒，再按一次儲存才存
    await room.click('#modal-contact >> text=儲存');
    await expect(room.locator('#contact-repeat-warning')).toContainText('照紀錄應該是「品德學習單5」');
    await expect(room.locator('#modal-contact')).toBeVisible();
    await room.click('#modal-contact >> text=儲存');
    await expect(room.locator('#modal-contact')).toBeHidden();
    await room.waitForTimeout(500);
    expect(await room.evaluate(() => state.daily.contact.fixed[5])).toEqual(['品德學習單#7', '英']);
    expect(room.errors).toEqual([]);
});

test('開啟早修作業：聯絡簿最後一行自動加「*早修作業：」；課程規劃不會放進聯絡簿；收作業拆成一項一項', async ({ browser }) => {
    const room = await openDevice(browser, createCloud());
    await enableMorning(room);
    await unlockTeacher(room, 'morning');
    // 沒開：輸入格藏起來，聯絡簿不會多一行
    await room.click('text=✏️ 編輯');
    await expect(room.locator('#task-to-contact')).not.toBeChecked();
    await expect(room.locator('#morning-hw-row')).toBeHidden();
    await room.fill('#task-input', '數8-2\n拔河說明');
    await room.fill('#contact-input', '國重L12\n國習P.94-95');
    await room.click('#modal-contact >> text=儲存');
    await expect.poll(() => room.evaluate(() => contactShown(state.daily.contact).items)).toEqual(['國重L12', '國習P.94-95']);
    // 開了：只要打後面的作業，存檔接在最後一行；課程規劃不會跑進去
    await room.click('text=✏️ 編輯');
    await room.locator('#task-to-contact').check();
    await expect(room.locator('#morning-hw-row')).toBeVisible();
    await room.fill('#morning-hw-input', '數課p.114-115，補考L11單課卷');
    await room.click('#modal-contact >> text=儲存');
    await expect.poll(() => room.evaluate(() => contactShown(state.daily.contact).items))
        .toEqual(['國重L12', '國習P.94-95', '*早修作業：數課p.114-115，補考L11單課卷']);
    await expect(room.locator('#contact-body .contact-paper')).toContainText('早修作業：數課p.114-115，補考L11單課卷');
    // 再打開：早修作業在下面的格子，聯絡簿內容裡不會重複；改了再存只會有一行
    await room.click('text=✏️ 編輯');
    await expect(room.locator('#task-to-contact')).toBeChecked();
    await expect(room.locator('#morning-hw-input')).toHaveValue('數課p.114-115，補考L11單課卷');
    await expect(room.locator('#contact-input')).toHaveValue('國重L12\n國習P.94-95');
    await room.fill('#morning-hw-input', '數課p.116');
    await room.click('#modal-contact >> text=儲存');
    await expect.poll(() => room.evaluate(() => contactShown(state.daily.contact).items))
        .toEqual(['國重L12', '國習P.94-95', '*早修作業：數課p.116']);
    // 收作業：早修作業拆開列出來
    const rows = await room.evaluate(() => ['國重L12', '*早修作業：數課p.114-115，補考L11單課卷']
        .flatMap((t) => isMorningLine(t) ? morningLineItems(t) : [t]).map((t) => parseContactLine(t, collectBases())).filter(Boolean).map((r) => r.base + '|' + r.detail));
    expect(rows).toEqual(['國重|L12', '數課|p.114-115', '補考|L11單課卷']);
    // 關掉：那一行拿掉
    await room.click('text=✏️ 編輯');
    await room.locator('#task-to-contact').uncheck();
    await room.click('#modal-contact >> text=儲存');
    await expect.poll(() => room.evaluate(() => contactShown(state.daily.contact).items)).toEqual(['國重L12', '國習P.94-95']);
    expect(room.errors).toEqual([]);
});

test('課程規劃：一行開頭打第幾節就顯示「第N節」，直式橫式都有；不會放進聯絡簿', async ({ browser }) => {
    const room = await openDevice(browser, createCloud());
    await enableMorning(room);
    await unlockTeacher(room, 'morning');
    expect(await room.evaluate(() => ['2 數8-2', '第3節 國L12', '5.英U3', '訂正國卷', '3/6 品德單'].map((t) => { const p = taskPeriod(t); return `${p.period}|${p.text}`; })))
        .toEqual(['2|數8-2', '3|國L12', '5|英U3', 'null|訂正國卷', 'null|3/6 品德單']);
    await room.click('text=✏️ 編輯');
    await room.fill('#task-input', '2 數8-2\n第4節 考L11單課卷');
    await room.fill('#contact-input', '國重L12');
    await room.click('#modal-contact >> text=儲存');
    await expect(room.locator('#morning-task')).toContainText('課程規劃');
    await expect(room.locator('#morning-task li')).toHaveText(['第2節數8-2', '第4節考L11單課卷']);
    await expect.poll(() => room.evaluate(() => contactShown(state.daily.contact).items))
        .toEqual(['國重L12']);
    await room.click('#task-layout-v');
    await expect(room.locator('#morning-task .contact-col .num')).toHaveText(['第2節', '第4節']);
    expect(room.errors).toEqual([]);
});
