/**
 * popup.js - 弹窗逻辑
 * 处理弹窗界面的交互、数据展示、消息通信
 * 优先直接读写 chrome.storage.local，不依赖 background 消息
 */

/* ========== DOM 元素 ========== */
const domainText = document.getElementById('domainText');
const formStatus = document.getElementById('formStatus');
const accountName = document.getElementById('accountName');
const accountUsername = document.getElementById('accountUsername');
const accountPassword = document.getElementById('accountPassword');
const passwordToggle = document.getElementById('passwordToggle');
const saveBtn = document.getElementById('saveBtn');
const accountList = document.getElementById('accountList');
const optionsBtn = document.getElementById('optionsBtn');
const autoSubmit = document.getElementById('autoSubmit');
const pickElementsBtn = document.getElementById('pickElementsBtn');

/* ========== 当前状态 ========== */
let currentDomain = '';
let currentTabId = null;
let currentAccounts = [];
let showPassword = false;

/* ========== 安全验证（锁屏逻辑） ========== */

const setupScreen = document.getElementById('setupScreen');
const lockScreen = document.getElementById('lockScreen');
const mainContent = document.getElementById('mainContent');

document.addEventListener('DOMContentLoaded', async () => {
    await checkSecurity();
});

async function checkSecurity() {
    const isSet = await Security.isMasterPasswordSet();

    if (!isSet) {
        // 首次使用，显示设置密码界面
        showScreen('setup');
        initSetupScreen();
    } else {
        // 已设置密码，检查会话
        const isValid = await Security.isSessionValid();
        if (isValid) {
            await unlockApp();
        } else {
            showScreen('lock');
            initLockScreen();
        }
    }
}

function showScreen(screen) {
    setupScreen.classList.remove('active');
    lockScreen.classList.remove('active');
    mainContent.classList.remove('active');

    if (screen === 'setup') {
        setupScreen.classList.add('active');
    } else if (screen === 'lock') {
        lockScreen.classList.add('active');
    } else {
        mainContent.classList.add('active');
    }
}

function initSetupScreen() {
    const setupPassword = document.getElementById('setupPassword');
    const setupPasswordConfirm = document.getElementById('setupPasswordConfirm');
    const setupBtn = document.getElementById('setupBtn');
    const setupError = document.getElementById('setupError');

    setupPassword.focus();

    setupBtn.addEventListener('click', async () => {
        const pwd = setupPassword.value;
        const confirm = setupPasswordConfirm.value;

        if (pwd.length < 4) {
            setupError.textContent = '密码至少4位';
            return;
        }
        if (pwd !== confirm) {
            setupError.textContent = '两次输入的密码不一致';
            return;
        }

        await Security.setMasterPassword(pwd);
        setupError.textContent = '';
        await unlockApp();
    });

    // 回车确认
    setupPasswordConfirm.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') setupBtn.click();
    });
}

function initLockScreen() {
    const lockPasswordInput = document.getElementById('lockPasswordInput');
    const unlockBtn = document.getElementById('unlockBtn');
    const lockError = document.getElementById('lockError');

    lockPasswordInput.value = '';
    lockError.textContent = '';
    lockPasswordInput.focus();

    const doUnlock = async () => {
        const pwd = lockPasswordInput.value;
        if (!pwd) {
            lockError.textContent = '请输入密码';
            return;
        }

        const result = await Security.verifyMasterPassword(pwd);
        if (result.success) {
            await unlockApp();
        } else {
            lockError.textContent = result.error;
            lockPasswordInput.value = '';
            lockPasswordInput.focus();
        }
    };

    unlockBtn.onclick = doUnlock;
    lockPasswordInput.onkeydown = (e) => {
        if (e.key === 'Enter') doUnlock();
    };
}

async function unlockApp() {
    showScreen('main');
    await loadCurrentDomain();
    await loadSettings();
    await loadAccounts();
    await checkTempSelectors();
    initPasswordToggle();
    await checkBackupReminder();
}

/* ========== 备份提醒 ========== */

async function checkBackupReminder() {
    const reminder = document.getElementById('backupReminder');
    const reminderText = document.getElementById('backupReminderText');
    const reminderBtn = document.getElementById('backupReminderBtn');
    const reminderClose = document.getElementById('backupReminderClose');

    const status = await Backup.checkBackupReminder();

    if (status.needed) {
        const daysText = status.daysSince >= 999 ? '很久' : status.daysSince;
        reminderText.textContent = '数据已 ' + daysText + ' 天未导出备份，建议备份到本地';
        reminder.classList.add('active');
    } else {
        reminder.classList.remove('active');
    }

    // 立即备份按钮
    reminderBtn.onclick = async () => {
        reminderBtn.textContent = '导出中...';
        reminderBtn.disabled = true;

        try {
            const result = await chrome.storage.local.get('accounts');
            const accounts = result.accounts || {};
            if (Object.keys(accounts).length === 0) {
                showToast('没有数据可导出', 'error');
                return;
            }

            const json = JSON.stringify(accounts, null, 2);
            const dateStr = new Date().toISOString().slice(0, 10);
            const defaultName = 'auto-fill-backup-' + dateStr + '.json';

            // 优先使用 File System Access API（选择任意位置）
            if (window.showSaveFilePicker) {
                try {
                    const handle = await window.showSaveFilePicker({
                        suggestedName: defaultName,
                        types: [{
                            description: 'JSON 文件',
                            accept: { 'application/json': ['.json'] }
                        }]
                    });
                    const writable = await handle.createWritable();
                    await writable.write(json);
                    await writable.close();
                    await chrome.storage.local.set({ lastExportTime: Date.now() });
                    showToast('备份成功', 'success');
                    reminder.classList.remove('active');
                    return;
                } catch (e) {
                    if (e.name === 'AbortError') return; // 用户取消
                    // 降级到自动下载
                }
            }

            // 降级：自动保存到下载文件夹
            const autoResult = await Backup.autoExportToFile();
            if (autoResult.success) {
                const settings = await Security.getSettings();
                const dir = settings.exportDir || 'AutoFillBackup';
                showToast('已导出到下载文件夹/' + dir, 'success');
                reminder.classList.remove('active');
            } else {
                showToast('导出失败: ' + autoResult.error, 'error');
            }
        } catch (error) {
            showToast('导出失败', 'error');
        } finally {
            reminderBtn.textContent = '立即备份';
            reminderBtn.disabled = false;
        }
    };

    // 关闭提醒（当天不再提醒）
    reminderClose.onclick = async () => {
        reminder.classList.remove('active');
        // 记录今天为已提醒，避免反复弹出
        await chrome.storage.local.set({ backupReminderDismissed: Date.now() });
    };
}

/**
 * 初始化密码显隐切换
 */
function initPasswordToggle() {
    passwordToggle.addEventListener('click', () => {
        showPassword = !showPassword;
        if (showPassword) {
            accountPassword.type = 'text';
            passwordToggle.textContent = '🙈';
            passwordToggle.title = '隐藏密码';
        } else {
            accountPassword.type = 'password';
            passwordToggle.textContent = '👁️';
            passwordToggle.title = '显示密码';
        }
    });
}

/**
 * 检查是否有临时选择器（选完元素后）
 */
async function checkTempSelectors() {
    const result = await chrome.storage.local.get('tempSelectors');
    if (result.tempSelectors) {
        // 显示明显的提示
        const tipDiv = document.createElement('div');
        tipDiv.className = 'temp-selector-tip';
        tipDiv.innerHTML = `
            <div class="tip-icon">🎉</div>
            <div class="tip-text">
                <strong>检测到已选择元素</strong>
                <div style="font-size:12px;color:#666;margin-top:3px">
                    用户名框: <code style="background:#f0f0f0;padding:1px 4px;border-radius:3px">${result.tempSelectors.username || '-'}</code><br>
                    密码框: <code style="background:#f0f0f0;padding:1px 4px;border-radius:3px">${result.tempSelectors.password || '-'}</code><br>
                    登录按钮: <code style="background:#f0f0f0;padding:1px 4px;border-radius:3px">${result.tempSelectors.submit || '-'}</code>
                </div>
            </div>
            <button class="clear-temp-btn" title="取消选择">×</button>
        `;
        tipDiv.style.cssText = `
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            color: white;
            padding: 12px;
            margin: -10px -12px 12px -12px;
            position: relative;
            border-radius: 8px;
        `;
        document.body.insertBefore(tipDiv, document.body.firstChild);

        // 添加样式给提示
        const style = document.createElement('style');
        style.textContent = `
            .temp-selector-tip .tip-icon {
                float: left;
                font-size: 28px;
                margin-right: 10px;
            }
            .temp-selector-tip .clear-temp-btn {
                position: absolute;
                right: 8px;
                top: 8px;
                background: rgba(255,255,255,0.2);
                border: none;
                color: white;
                width: 24px;
                height: 24px;
                border-radius: 50%;
                cursor: pointer;
                font-size: 16px;
                line-height: 1;
            }
            .temp-selector-tip .clear-temp-btn:hover {
                background: rgba(255,255,255,0.3);
            }
        `;
        document.head.appendChild(style);

        // 取消按钮
        tipDiv.querySelector('.clear-temp-btn').addEventListener('click', async () => {
            await chrome.storage.local.remove('tempSelectors');
            tipDiv.remove();
        });

        // 保存账号时自动带上选择器
        window._tempSelectors = result.tempSelectors;
    }
}

/* ========== 与 content script 通信的辅助函数 ========== */

/**
 * 向当前标签页发送消息，如果 content script 未加载则自动注入
 * @param {number} tabId - 标签页 ID
 * @param {Object} message - 消息对象
 * @returns {Object} - 响应
 */
async function sendTabMessage(tabId, message) {
    try {
        return await chrome.tabs.sendMessage(tabId, message);
    } catch (e) {
        // content script 未加载，尝试注入
        console.log('Content script 未加载，正在注入...');
        await chrome.scripting.executeScript({
            target: { tabId: tabId },
            files: ['content.js']
        });
        // 等待脚本初始化
        await new Promise(resolve => setTimeout(resolve, 200));
        return await chrome.tabs.sendMessage(tabId, message);
    }
}

/**
 * 获取当前标签页的域名
 * 兼容 file:// 协议（使用文件路径作为标识）
 */
async function loadCurrentDomain() {
    try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab && tab.url) {
            currentTabId = tab.id;
            const url = new URL(tab.url);

            // 兼容 file:// 协议：hostname 为空时用 pathname 或完整 URL 作为标识
            if (url.protocol === 'file:') {
                // file:///P:/workspace/test/login.html -> file:///P:/workspace/test/login.html
                currentDomain = url.href;
            } else {
                currentDomain = url.hostname || url.href;
            }

            domainText.textContent = currentDomain.length > 50
                ? currentDomain.substring(0, 50) + '...'
                : currentDomain;
            domainText.title = currentDomain;

            // 检测页面是否有登录表单
            try {
                const response = await sendTabMessage(tab.id, { action: 'detectForm' });
                if (response && response.hasForm) {
                    formStatus.textContent = '检测到表单';
                    formStatus.className = 'form-status found';
                } else {
                    formStatus.textContent = '未检测到表单';
                    formStatus.className = 'form-status not-found';
                }
            } catch (e) {
                formStatus.textContent = '无法检测';
                formStatus.className = 'form-status not-found';
            }
        } else {
            domainText.textContent = '无法获取域名';
            formStatus.textContent = '';
        }
    } catch (error) {
        console.error('获取域名失败:', error);
        domainText.textContent = '获取失败';
    }
}

/**
 * 加载设置
 */
async function loadSettings() {
    try {
        const result = await chrome.storage.local.get('settings');
        const settings = result.settings || {};
        autoSubmit.checked = settings.autoSubmit || false;
    } catch (error) {
        console.error('加载设置失败:', error);
    }
}

/**
 * 加载当前域名的账号列表（直接读取 storage）
 */
async function loadAccounts() {
    if (!currentDomain) return;

    try {
        const result = await chrome.storage.local.get('accounts');
        const allAccounts = result.accounts || {};
        currentAccounts = allAccounts[currentDomain] || [];
        renderAccountList(currentAccounts);
    } catch (error) {
        console.error('加载账号失败:', error);
    }
}

/* ========== 渲染账号列表 ========== */

function renderAccountList(accounts) {
    if (!accounts || accounts.length === 0) {
        accountList.innerHTML = `
            <div class="empty-state">
                <div class="empty-icon">📭</div>
                <p>暂无保存的账号</p>
            </div>
        `;
        return;
    }

    accountList.innerHTML = accounts.map(account => `
        <div class="account-item" data-id="${account.id}">
            <div class="account-avatar">${(account.name || account.username).charAt(0).toUpperCase()}</div>
            <div class="account-info">
                <div class="account-name">${escapeHtml(account.name || account.username)}</div>
                <div class="account-username">${escapeHtml(account.username)}${account.selectors ? ' 🎯' : ''}</div>
                <div class="account-password" data-id="${account.id}" data-pwd="${escapeAttr(account.password)}" data-visible="false">🔒 点击查看密码</div>
            </div>
            <div class="account-actions">
                <button class="action-btn fill" data-id="${account.id}" title="填写此账号">✏️</button>
                <button class="action-btn delete" data-id="${account.id}" title="删除此账号">🗑️</button>
            </div>
        </div>
    `).join('');

    accountList.querySelectorAll('.action-btn.fill').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            fillAccount(btn.dataset.id);
        });
    });

    accountList.querySelectorAll('.action-btn.delete').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            deleteAccount(btn.dataset.id);
        });
    });

    accountList.querySelectorAll('.account-password').forEach(el => {
        el.addEventListener('click', (e) => {
            e.stopPropagation();
            const isVisible = el.dataset.visible === 'true';
            if (isVisible) {
                el.textContent = '🔒 点击查看密码';
                el.dataset.visible = 'false';
            } else {
                el.textContent = '🔓 ' + el.dataset.pwd;
                el.dataset.visible = 'true';
            }
        });
    });

    accountList.querySelectorAll('.account-item').forEach(item => {
        item.addEventListener('click', (e) => {
            if (!e.target.classList.contains('account-password')) {
                fillAccount(item.dataset.id);
            }
        });
    });
}

/* ========== 保存账号（直接写 storage） ========== */

saveBtn.addEventListener('click', async () => {
    const name = accountName.value.trim();
    const username = accountUsername.value.trim();
    const password = accountPassword.value.trim();

    if (!username) {
        showToast('请输入用户名', 'error');
        accountUsername.focus();
        return;
    }
    if (!password) {
        showToast('请输入密码', 'error');
        accountPassword.focus();
        return;
    }
    if (!currentDomain) {
        showToast('无法获取当前域名', 'error');
        return;
    }

    saveBtn.disabled = true;
    saveBtn.textContent = '保存中...';

    try {
        const result = await chrome.storage.local.get('accounts');
        const accounts = result.accounts || {};

        // 自动备份
        await Backup.createSnapshot(accounts, '保存账号');

        if (!accounts[currentDomain]) {
            accounts[currentDomain] = [];
        }

        // 检查是否有临时选择器，有就用上
        const tempResult = await chrome.storage.local.get('tempSelectors');
        const selectors = tempResult.tempSelectors || null;

        // 每次保存都创建新记录
        const accountId = 'acc_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
        accounts[currentDomain].push({
            id: accountId,
            name: name || username,
            username: username,
            password: password,
            selectors: selectors,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
        });

        await chrome.storage.local.set({ accounts });

        // 清除临时选择器
        if (selectors) {
            await chrome.storage.local.remove('tempSelectors');
            // 移除提示条
            const tipDiv = document.querySelector('.temp-selector-tip');
            if (tipDiv) tipDiv.remove();
        }

        showToast(selectors ? '保存成功（已绑定元素选择器）' : '保存成功', 'success');
        accountName.value = '';
        accountUsername.value = '';
        accountPassword.value = '';
        await loadAccounts();
    } catch (error) {
        console.error('保存账号失败:', error);
        showToast('保存失败', 'error');
    } finally {
        saveBtn.disabled = false;
        saveBtn.textContent = '保存账号';
    }
});

/* ========== 填写账号 ========== */

async function fillAccount(accountId) {
    const account = currentAccounts.find(acc => acc.id === accountId);
    if (!account) {
        showToast('账号不存在', 'error');
        return;
    }

    try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab) {
            showToast('无法获取当前标签页', 'error');
            return;
        }

        const response = await sendTabMessage(tab.id, {
            action: 'fillForm',
            data: {
                username: account.username,
                password: account.password,
                autoSubmit: autoSubmit.checked,
                selectors: account.selectors || null
            }
        });

        if (response && response.success) {
            showToast(autoSubmit.checked ? '已填写，即将自动提交...' : '填写成功', 'success');
        } else {
            showToast(response ? response.message : '填写失败', 'error');
        }
    } catch (error) {
        console.error('填写账号失败:', error);
        showToast('填写失败，请刷新页面重试', 'error');
    }
}

/* ========== 删除账号（直接写 storage） ========== */

async function deleteAccount(accountId) {
    if (!confirm('确定要删除此账号吗？')) return;

    try {
        const result = await chrome.storage.local.get('accounts');
        const accounts = result.accounts || {};

        // 自动备份
        await Backup.createSnapshot(accounts, '删除账号');

        if (accounts[currentDomain]) {
            accounts[currentDomain] = accounts[currentDomain].filter(acc => acc.id !== accountId);
            if (accounts[currentDomain].length === 0) {
                delete accounts[currentDomain];
            }
            await chrome.storage.local.set({ accounts });
        }

        showToast('已删除', 'success');
        await loadAccounts();
    } catch (error) {
        console.error('删除账号失败:', error);
        showToast('删除失败', 'error');
    }
}

/* ========== 自定义选择元素 ========== */

pickElementsBtn.addEventListener('click', async () => {
    if (!currentTabId) {
        showToast('无法获取当前标签页', 'error');
        return;
    }

    try {
        await sendTabMessage(currentTabId, { action: 'startPicking' });
        showToast('请在页面上点击选择元素', 'success');
        // 关闭 popup 让用户能看到页面
        window.close();
    } catch (error) {
        console.error('启动元素选择失败:', error);
        showToast('启动失败，请刷新页面重试', 'error');
    }
});

/* ========== 设置 ========== */

autoSubmit.addEventListener('change', async () => {
    try {
        const result = await chrome.storage.local.get('settings');
        const settings = result.settings || {};
        settings.autoSubmit = autoSubmit.checked;
        await chrome.storage.local.set({ settings });
    } catch (error) {
        console.error('保存设置失败:', error);
    }
});

/* ========== 打开管理页面 ========== */

optionsBtn.addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
});

/* ========== 锁定插件 ========== */

document.getElementById('lockBtn').addEventListener('click', async () => {
    await Security.lock();
    showScreen('lock');
    initLockScreen();
});

/* ========== 折叠添加账号 ========== */

document.getElementById('addSectionToggle').addEventListener('click', () => {
    document.getElementById('addSection').classList.toggle('collapsed');
});

/* ========== Toast 提示 ========== */

function showToast(message, type = '') {
    const toast = document.getElementById('toast');
    toast.textContent = message;
    toast.className = 'toast show ' + type;
    setTimeout(() => { toast.className = 'toast'; }, 2000);
}

/* ========== 工具函数 ========== */

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function escapeAttr(text) {
    if (!text) return '';
    return String(text)
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}
