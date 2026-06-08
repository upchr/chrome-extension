/**
 * options.js - 管理页面逻辑
 * 直接读写 chrome.storage.local，不依赖 background 消息
 */

/* ========== 全局状态 ========== */
var allAccounts = {};
var selectedAccounts = new Set();

/* ========== 安全验证 ========== */
document.addEventListener('DOMContentLoaded', checkSecurity);

async function checkSecurity() {
    var isSet = await Security.isMasterPasswordSet();

    if (!isSet) {
        showOptionsScreen('setup');
        initSetupScreen();
    } else {
        var isValid = await Security.isSessionValid();
        if (isValid) {
            await unlockOptions();
        } else {
            showOptionsScreen('lock');
            initLockScreen();
        }
    }
}

function showOptionsScreen(screen) {
    document.getElementById('setupScreen').classList.remove('active');
    document.getElementById('lockScreen').classList.remove('active');

    if (screen === 'setup') {
        document.getElementById('setupScreen').classList.add('active');
    } else if (screen === 'lock') {
        document.getElementById('lockScreen').classList.add('active');
    }
    // 主内容始终可见，锁屏 overlay 遮盖
}

function initSetupScreen() {
    var setupPassword = document.getElementById('setupPassword');
    var setupPasswordConfirm = document.getElementById('setupPasswordConfirm');
    var setupBtn = document.getElementById('setupBtn');
    var setupError = document.getElementById('setupError');

    setupPassword.focus();

    setupBtn.addEventListener('click', async function() {
        var pwd = setupPassword.value;
        var confirm = setupPasswordConfirm.value;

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
        await unlockOptions();
    });

    setupPasswordConfirm.addEventListener('keydown', function(e) {
        if (e.key === 'Enter') setupBtn.click();
    });
}

function initLockScreen() {
    var lockPasswordInput = document.getElementById('lockPasswordInput');
    var unlockBtn = document.getElementById('unlockBtn');
    var lockError = document.getElementById('lockError');

    lockPasswordInput.value = '';
    lockError.textContent = '';
    lockPasswordInput.focus();

    var doUnlock = async function() {
        var pwd = lockPasswordInput.value;
        if (!pwd) {
            lockError.textContent = '请输入密码';
            return;
        }

        var result = await Security.verifyMasterPassword(pwd);
        if (result.success) {
            await unlockOptions();
        } else {
            lockError.textContent = result.error;
            lockPasswordInput.value = '';
            lockPasswordInput.focus();
        }
    };

    unlockBtn.onclick = doUnlock;
    lockPasswordInput.onkeydown = function(e) {
        if (e.key === 'Enter') doUnlock();
    };
}

async function unlockOptions() {
    showOptionsScreen('main');
    await loadAllAccounts();
}

// 监听 storage 变化，自动刷新显示
chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.accounts) {
        allAccounts = changes.accounts.newValue || {};
        renderAll();
    }
});

/**
 * 加载所有账号（直接读取 chrome.storage.local）
 */
async function loadAllAccounts() {
    try {
        var result = await chrome.storage.local.get('accounts');
        allAccounts = result.accounts || {};
        renderAll();
    } catch (error) {
        console.error('加载账号失败:', error);
        allAccounts = {};
        renderAll();
    }
}

/**
 * 渲染所有内容
 */
function renderAll() {
    renderStats();
    var searchValue = document.getElementById('searchInput').value.trim();
    renderAccountGroups(searchValue);
}

/**
 * 渲染统计信息
 */
function renderStats() {
    var domains = Object.keys(allAccounts);
    var total = 0;
    for (var i = 0; i < domains.length; i++) {
        total += (allAccounts[domains[i]] || []).length;
    }
    document.getElementById('totalDomains').textContent = domains.length;
    document.getElementById('totalAccounts').textContent = total;
}

/**
 * 渲染账号分组
 */
function renderAccountGroups(filter) {
    var container = document.getElementById('accountContainer');
    var domains = Object.keys(allAccounts);

    if (domains.length === 0) {
        container.innerHTML =
            '<div class="empty-state">' +
                '<div class="empty-icon">📭</div>' +
                '<h3>暂无保存的账号</h3>' +
                '<p>在登录页面使用插件保存账号后，将在此处显示</p>' +
            '</div>';
        return;
    }

    var filterLower = (filter || '').toLowerCase();
    var html = '';

    for (var d = 0; d < domains.length; d++) {
        var domain = domains[d];
        var accounts = allAccounts[domain] || [];

        // 过滤
        var filteredAccounts = [];
        if (filterLower) {
            if (domain.toLowerCase().indexOf(filterLower) !== -1) {
                filteredAccounts = accounts;
            } else {
                for (var a = 0; a < accounts.length; a++) {
                    var acc = accounts[a];
                    if ((acc.username || '').toLowerCase().indexOf(filterLower) !== -1 ||
                        (acc.name || '').toLowerCase().indexOf(filterLower) !== -1) {
                        filteredAccounts.push(acc);
                    }
                }
            }
        } else {
            filteredAccounts = accounts;
        }

        if (filteredAccounts.length === 0 && filterLower) continue;

        html += renderDomainGroup(domain, filteredAccounts);
    }

    if (!html) {
        container.innerHTML =
            '<div class="empty-state">' +
                '<div class="empty-icon">🔍</div>' +
                '<h3>未找到匹配的账号</h3>' +
                '<p>尝试其他搜索关键词</p>' +
            '</div>';
        return;
    }

    container.innerHTML = html;
    bindEvents();
}

/**
 * 渲染单个域名分组
 */
function renderDomainGroup(domain, accounts) {
    var html =
        '<div class="domain-group" data-domain="' + escapeAttr(domain) + '">' +
            '<div class="domain-header">' +
                '<div class="domain-name">' +
                    '🌐 ' + escapeHtml(domain) +
                    ' <span class="domain-count">' + accounts.length + ' 个账号</span>' +
                '</div>' +
                '<div class="domain-actions">' +
                    '<button class="domain-action-btn delete-domain-btn" data-domain="' + escapeAttr(domain) + '">删除全部</button>' +
                '</div>' +
            '</div>' +
            '<table class="account-table">' +
                '<thead>' +
                    '<tr>' +
                        '<th><input type="checkbox" class="select-all-domain" data-domain="' + escapeAttr(domain) + '"></th>' +
                        '<th>名称</th>' +
                        '<th>用户名</th>' +
                        '<th>密码</th>' +
                        '<th>DOM选择器</th>' +
                        '<th>创建时间</th>' +
                        '<th>操作</th>' +
                    '</tr>' +
                '</thead>' +
                '<tbody>';

    for (var i = 0; i < accounts.length; i++) {
        var acc = accounts[i];
        html +=
            '<tr>' +
                '<td><input type="checkbox" class="select-account" data-domain="' + escapeAttr(domain) + '" data-id="' + escapeAttr(acc.id) + '"></td>' +
                '<td class="account-name-cell">' + escapeHtml(acc.name || acc.username) + '</td>' +
                '<td class="account-username-cell">' + escapeHtml(acc.username) + '</td>' +
                '<td class="account-password-cell" data-pwd="' + escapeAttr(acc.password) + '">••••••</td>' +
                '<td class="account-selectors-cell">' + renderSelectors(acc.selectors) + '</td>' +
                '<td class="account-date-cell">' + formatDate(acc.createdAt) + '</td>' +
                '<td>' +
                    '<div class="table-actions">' +
                        '<button class="table-btn show-pwd-btn" data-domain="' + escapeAttr(domain) + '" data-id="' + escapeAttr(acc.id) + '">显示</button>' +
                        '<button class="table-btn delete delete-account-btn" data-domain="' + escapeAttr(domain) + '" data-id="' + escapeAttr(acc.id) + '">删除</button>' +
                    '</div>' +
                '</td>' +
            '</tr>';
    }

    html += '</tbody></table></div>';
    return html;
}

/**
 * 渲染 selectors 可读信息
 */
function renderSelectors(selectors) {
    if (!selectors) {
        return '<span class="auto-detect-label">自动识别</span>';
    }
    var parts = [];
    if (selectors.username) {
        parts.push('<span class="selector-label">用户名:</span> <span class="selector-tag">' + escapeHtml(selectors.username) + '</span>');
    }
    if (selectors.password) {
        parts.push('<span class="selector-label">密码:</span> <span class="selector-tag">' + escapeHtml(selectors.password) + '</span>');
    }
    if (selectors.submit) {
        parts.push('<span class="selector-label">登录:</span> <span class="selector-tag">' + escapeHtml(selectors.submit) + '</span>');
    }
    if (parts.length === 0) {
        return '<span class="auto-detect-label">自动识别</span>';
    }
    return parts.join(' ');
}

/**
 * 绑定事件
 */
function bindEvents() {
    // 删除域名下所有账号
    var deleteDomainBtns = document.querySelectorAll('.delete-domain-btn');
    for (var i = 0; i < deleteDomainBtns.length; i++) {
        (function(btn) {
            btn.addEventListener('click', async function() {
                var domain = btn.dataset.domain;
                if (!confirm('确定要删除 ' + domain + ' 下的所有账号吗？')) return;
                if (!(await requirePasswordConfirm())) return;
                var result = await chrome.storage.local.get('accounts');
                var accounts = result.accounts || {};
                await Backup.createSnapshot(accounts, '删除站点 ' + domain);
                delete accounts[domain];
                await chrome.storage.local.set({ accounts: accounts });
                showToast('已删除', 'success');
                await loadAllAccounts();
            });
        })(deleteDomainBtns[i]);
    }

    // 删除单个账号
    var deleteAccountBtns = document.querySelectorAll('.delete-account-btn');
    for (var i = 0; i < deleteAccountBtns.length; i++) {
        (function(btn) {
            btn.addEventListener('click', async function() {
                var domain = btn.dataset.domain;
                var accountId = btn.dataset.id;
                if (!confirm('确定要删除此账号吗？')) return;
                if (!(await requirePasswordConfirm())) return;
                var result = await chrome.storage.local.get('accounts');
                var accounts = result.accounts || {};
                await Backup.createSnapshot(accounts, '删除账号');
                if (accounts[domain]) {
                    accounts[domain] = accounts[domain].filter(function(acc) {
                        return acc.id !== accountId;
                    });
                    if (accounts[domain].length === 0) delete accounts[domain];
                    await chrome.storage.local.set({ accounts: accounts });
                }
                showToast('已删除', 'success');
                await loadAllAccounts();
            });
        })(deleteAccountBtns[i]);
    }

    // 显示/隐藏密码
    var showPwdBtns = document.querySelectorAll('.show-pwd-btn');
    for (var i = 0; i < showPwdBtns.length; i++) {
        (function(btn) {
            btn.addEventListener('click', function() {
                var isShowing = btn.textContent === '隐藏';
                var cell = btn.closest('tr').querySelector('.account-password-cell');
                if (isShowing) {
                    cell.textContent = '••••••';
                    btn.textContent = '显示';
                } else {
                    cell.textContent = cell.dataset.pwd;
                    btn.textContent = '隐藏';
                }
            });
        })(showPwdBtns[i]);
    }

    // 全选/取消全选（域名级别）
    var selectAllCheckboxes = document.querySelectorAll('.select-all-domain');
    for (var i = 0; i < selectAllCheckboxes.length; i++) {
        (function(checkbox) {
            checkbox.addEventListener('change', function() {
                var domain = checkbox.dataset.domain;
                var checked = checkbox.checked;
                var items = document.querySelectorAll('.select-account[data-domain="' + domain + '"]');
                for (var j = 0; j < items.length; j++) {
                    items[j].checked = checked;
                    if (checked) {
                        selectedAccounts.add(items[j].dataset.id);
                    } else {
                        selectedAccounts.delete(items[j].dataset.id);
                    }
                }
                updateDeleteSelectedBtn();
            });
        })(selectAllCheckboxes[i]);
    }

    // 单个选择
    var selectAccountCheckboxes = document.querySelectorAll('.select-account');
    for (var i = 0; i < selectAccountCheckboxes.length; i++) {
        (function(checkbox) {
            checkbox.addEventListener('change', function() {
                if (checkbox.checked) {
                    selectedAccounts.add(checkbox.dataset.id);
                } else {
                    selectedAccounts.delete(checkbox.dataset.id);
                }
                updateDeleteSelectedBtn();
            });
        })(selectAccountCheckboxes[i]);
    }
}

/**
 * 更新批量删除按钮状态
 */
function updateDeleteSelectedBtn() {
    var btn = document.getElementById('deleteSelectedBtn');
    btn.disabled = selectedAccounts.size === 0;
    btn.textContent = selectedAccounts.size > 0
        ? '🗑️ 批量删除 (' + selectedAccounts.size + ')'
        : '🗑️ 批量删除';
}

/* ========== 密码二次确认 ========== */
async function requirePasswordConfirm(actionDesc) {
    var isValid = await Security.isSessionValid();
    if (isValid) return true;

    var pwd = prompt('此操作需要密码确认，请输入访问密码：');
    if (!pwd) return false;

    var result = await Security.verifyMasterPassword(pwd);
    if (!result.success) {
        showToast(result.error, 'error');
        return false;
    }
    return true;
}

/* ========== 搜索 ========== */
document.getElementById('searchInput').addEventListener('input', function(e) {
    renderAccountGroups(e.target.value.trim());
});

/* ========== 刷新按钮 ========== */
document.getElementById('refreshBtn').addEventListener('click', async function() {
    await loadAllAccounts();
    showToast('已刷新', 'success');
});

/* ========== 锁定按钮 ========== */
document.getElementById('lockBtn').addEventListener('click', async function() {
    await Security.lock();
    showOptionsScreen('lock');
    initLockScreen();
});

/* ========== 修改密码 ========== */
var changePwdModal = document.getElementById('changePwdModal');

document.getElementById('changePwdBtn').addEventListener('click', function() {
    changePwdModal.classList.add('show');
    document.getElementById('oldPwdInput').value = '';
    document.getElementById('newPwdInput').value = '';
    document.getElementById('confirmPwdInput').value = '';
    document.getElementById('changePwdError').textContent = '';
    document.getElementById('oldPwdInput').focus();
});

document.getElementById('changePwdCancelBtn').addEventListener('click', function() {
    changePwdModal.classList.remove('show');
});

document.getElementById('changePwdConfirmBtn').addEventListener('click', async function() {
    var oldPwd = document.getElementById('oldPwdInput').value;
    var newPwd = document.getElementById('newPwdInput').value;
    var confirmPwd = document.getElementById('confirmPwdInput').value;
    var errorEl = document.getElementById('changePwdError');

    if (newPwd.length < 4) {
        errorEl.textContent = '新密码至少4位';
        return;
    }
    if (newPwd !== confirmPwd) {
        errorEl.textContent = '两次输入的新密码不一致';
        return;
    }

    var result = await Security.changeMasterPassword(oldPwd, newPwd);
    if (result.success) {
        changePwdModal.classList.remove('show');
        showToast('密码修改成功', 'success');
    } else {
        errorEl.textContent = result.error;
    }
});

changePwdModal.addEventListener('click', function(e) {
    if (e.target === changePwdModal) {
        changePwdModal.classList.remove('show');
    }
});

/* ========== 备份恢复 ========== */
var backupModal = document.getElementById('backupModal');

document.getElementById('backupBtn').addEventListener('click', async function() {
    backupModal.classList.add('show');
    await renderBackupList();
});

document.getElementById('backupCloseBtn').addEventListener('click', function() {
    backupModal.classList.remove('show');
});

backupModal.addEventListener('click', function(e) {
    if (e.target === backupModal) {
        backupModal.classList.remove('show');
    }
});

/* ========== 设置 ========== */
var settingsModal = document.getElementById('settingsModal');

document.getElementById('settingsBtn').addEventListener('click', async function() {
    settingsModal.classList.add('show');
    // 加载当前设置
    var settings = await Security.getSettings();
    document.getElementById('exportDirInput').value = settings.exportDir || 'AutoFillBackup';
    document.getElementById('exportIntervalInput').value = settings.exportIntervalDays || 7;
    document.getElementById('sessionTimeoutInput').value = settings.sessionTimeout || 5;
    document.getElementById('settingsError').textContent = '';
});

document.getElementById('settingsCancelBtn').addEventListener('click', function() {
    settingsModal.classList.remove('show');
});

settingsModal.addEventListener('click', function(e) {
    if (e.target === settingsModal) {
        settingsModal.classList.remove('show');
    }
});

document.getElementById('settingsSaveBtn').addEventListener('click', async function() {
    var exportDir = document.getElementById('exportDirInput').value.trim();
    var intervalDays = parseInt(document.getElementById('exportIntervalInput').value, 10);
    var sessionTimeout = parseInt(document.getElementById('sessionTimeoutInput').value, 10);
    var errorEl = document.getElementById('settingsError');

    // 校验目录名（不能包含特殊字符）
    if (exportDir && /[\\/:*?"<>|]/.test(exportDir)) {
        errorEl.textContent = '目录名不能包含 \\ / : * ? " < > |';
        return;
    }

    if (isNaN(intervalDays) || intervalDays < 1 || intervalDays > 90) {
        errorEl.textContent = '提醒间隔需在 1-90 天之间';
        return;
    }

    if (isNaN(sessionTimeout) || sessionTimeout < 1 || sessionTimeout > 60) {
        errorEl.textContent = '会话超时需在 1-60 分钟之间';
        return;
    }

    var settings = {
        exportDir: exportDir || 'AutoFillBackup',
        exportIntervalDays: intervalDays,
        sessionTimeout: sessionTimeout
    };

    await Security.saveSettings(settings);
    settingsModal.classList.remove('show');
    showToast('设置已保存', 'success');
});

async function renderBackupList() {
    var backups = await Backup.getBackups();
    var container = document.getElementById('backupList');

    if (backups.length === 0) {
        container.innerHTML =
            '<div style="text-align:center;color:#c0c4cc;padding:30px">' +
                '<div style="font-size:32px;margin-bottom:8px">📭</div>' +
                '<div>暂无备份记录</div>' +
                '<div style="font-size:12px;margin-top:4px">账号数据变更时会自动创建备份</div>' +
            '</div>';
        return;
    }

    var html = '';
    for (var i = 0; i < backups.length; i++) {
        var bak = backups[i];
        html +=
            '<div style="border:1px solid #ebeef5;border-radius:8px;padding:14px;margin-bottom:10px">' +
                '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">' +
                    '<div>' +
                        '<div style="font-size:14px;font-weight:600;color:#303133">' + Backup.formatTime(bak.timestamp) + '</div>' +
                        '<div style="font-size:12px;color:#909399;margin-top:2px">' + escapeHtml(bak.reason) + '</div>' +
                    '</div>' +
                    '<div style="text-align:right">' +
                        '<div style="font-size:12px;color:#606266">' + bak.domainCount + ' 个站点</div>' +
                        '<div style="font-size:12px;color:#909399">' + bak.accountCount + ' 个账号</div>' +
                    '</div>' +
                '</div>' +
                '<div style="display:flex;gap:8px">' +
                    '<button class="modal-btn primary" style="flex:1;padding:6px 12px;font-size:12px" data-restore="' + escapeAttr(bak.id) + '">恢复此版本</button>' +
                    '<button class="modal-btn" style="padding:6px 12px;font-size:12px" data-delete-bak="' + escapeAttr(bak.id) + '">删除</button>' +
                '</div>' +
            '</div>';
    }

    container.innerHTML = html;

    // 绑定恢复事件
    container.querySelectorAll('[data-restore]').forEach(function(btn) {
        btn.addEventListener('click', async function() {
            var backupId = btn.dataset.restore;
            if (!confirm('确定要恢复到此版本吗？当前数据将被替换（恢复前会自动备份）。')) return;
            if (!(await requirePasswordConfirm())) return;
            var result = await Backup.restore(backupId);
            if (result.success) {
                showToast('已恢复备份', 'success');
                await loadAllAccounts();
                await renderBackupList();
            } else {
                showToast(result.error, 'error');
            }
        });
    });

    // 绑定删除备份事件
    container.querySelectorAll('[data-delete-bak]').forEach(function(btn) {
        btn.addEventListener('click', async function() {
            if (!confirm('确定要删除此备份吗？')) return;
            await Backup.deleteBackup(btn.dataset.deleteBak);
            showToast('备份已删除', 'success');
            await renderBackupList();
        });
    });
}

/* ========== 导出数据 ========== */
document.getElementById('exportBtn').addEventListener('click', async function() {
    if (!(await requirePasswordConfirm())) return;
    try {
        var result = await chrome.storage.local.get('accounts');
        var data = result.accounts || {};
        if (Object.keys(data).length === 0) {
            showToast('没有数据可导出', 'error');
            return;
        }
        var json = JSON.stringify(data, null, 2);
        var dateStr = new Date().toISOString().slice(0, 10);
        var defaultName = 'auto-fill-accounts-' + dateStr + '.json';

        // 优先使用 File System Access API（可选择任意位置）
        if (window.showSaveFilePicker) {
            try {
                var handle = await window.showSaveFilePicker({
                    suggestedName: defaultName,
                    types: [{
                        description: 'JSON 文件',
                        accept: { 'application/json': ['.json'] }
                    }]
                });
                var writable = await handle.createWritable();
                await writable.write(json);
                await writable.close();
                // 记录导出时间
                await chrome.storage.local.set({ lastExportTime: Date.now() });
                showToast('导出成功', 'success');
                return;
            } catch (e) {
                if (e.name === 'AbortError') return; // 用户取消
                // 降级到传统方式
            }
        }

        // 降级：传统下载方式
        var blob = new Blob([json], { type: 'application/json' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = defaultName;
        a.click();
        URL.revokeObjectURL(url);
        await chrome.storage.local.set({ lastExportTime: Date.now() });
        showToast('导出成功', 'success');
    } catch (error) {
        console.error('导出失败:', error);
        showToast('导出失败', 'error');
    }
});

/* ========== 导入数据 ========== */
var importModal = document.getElementById('importModal');
var importData = document.getElementById('importData');

document.getElementById('importBtn').addEventListener('click', function() {
    importModal.classList.add('show');
    importData.value = '';
    importData.focus();
});

document.getElementById('importCancelBtn').addEventListener('click', function() {
    importModal.classList.remove('show');
});

document.getElementById('importConfirmBtn').addEventListener('click', async function() {
    var text = importData.value.trim();
    if (!text) {
        showToast('请粘贴 JSON 数据', 'error');
        return;
    }

    try {
        var data = JSON.parse(text);
        if (!data || typeof data !== 'object') {
            showToast('数据格式无效', 'error');
            return;
        }

        var result = await chrome.storage.local.get('accounts');
        var existingAccounts = result.accounts || {};
        await Backup.createSnapshot(existingAccounts, '导入数据');
        var importedCount = 0;

        var entries = Object.entries(data);
        for (var i = 0; i < entries.length; i++) {
            var domain = entries[i][0];
            var accountList = entries[i][1];
            if (!Array.isArray(accountList)) continue;
            if (!existingAccounts[domain]) existingAccounts[domain] = [];
            for (var j = 0; j < accountList.length; j++) {
                var account = accountList[j];
                var exists = existingAccounts[domain].some(function(acc) {
                    return acc.username === account.username;
                });
                if (!exists) {
                    if (!account.id) account.id = 'acc_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
                    existingAccounts[domain].push(account);
                    importedCount++;
                }
            }
        }

        await chrome.storage.local.set({ accounts: existingAccounts });
        showToast('导入成功，新增 ' + importedCount + ' 个账号', 'success');
        importModal.classList.remove('show');
        await loadAllAccounts();
    } catch (error) {
        showToast('JSON 格式无效', 'error');
    }
});

// 点击模态框外部关闭
importModal.addEventListener('click', function(e) {
    if (e.target === importModal) {
        importModal.classList.remove('show');
    }
});

/* ========== 批量删除 ========== */
document.getElementById('deleteSelectedBtn').addEventListener('click', async function() {
    if (selectedAccounts.size === 0) return;
    if (!confirm('确定要删除选中的 ' + selectedAccounts.size + ' 个账号吗？')) return;
    if (!(await requirePasswordConfirm())) return;

    var result = await chrome.storage.local.get('accounts');
    var accounts = result.accounts || {};
    await Backup.createSnapshot(accounts, '批量删除');
    var deletedCount = 0;

    selectedAccounts.forEach(function(accountId) {
        var domainKeys = Object.keys(accounts);
        for (var i = 0; i < domainKeys.length; i++) {
            var domain = domainKeys[i];
            var domainAccounts = accounts[domain];
            var idx = -1;
            for (var j = 0; j < domainAccounts.length; j++) {
                if (domainAccounts[j].id === accountId) {
                    idx = j;
                    break;
                }
            }
            if (idx !== -1) {
                domainAccounts.splice(idx, 1);
                if (domainAccounts.length === 0) delete accounts[domain];
                deletedCount++;
                break;
            }
        }
    });

    await chrome.storage.local.set({ accounts: accounts });
    selectedAccounts.clear();
    updateDeleteSelectedBtn();
    showToast('已删除 ' + deletedCount + ' 个账号', 'success');
    await loadAllAccounts();
});

/* ========== Toast ========== */
function showToast(message, type) {
    var toast = document.getElementById('toast');
    toast.textContent = message;
    toast.className = 'toast show ' + (type || '');
    setTimeout(function() { toast.className = 'toast'; }, 2500);
}

/* ========== 工具函数 ========== */
function escapeHtml(text) {
    if (!text) return '';
    var div = document.createElement('div');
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

function formatDate(dateStr) {
    if (!dateStr) return '-';
    try {
        var date = new Date(dateStr);
        return date.toLocaleDateString('zh-CN') + ' ' + date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
    } catch (e) {
        return '-';
    }
}
