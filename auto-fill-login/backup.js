/**
 * backup.js - 自动备份模块
 * 每次账号数据变更时自动保存快照，保留最近 3 个版本
 * 支持自动导出到下载文件夹 + 备份提醒
 */

const Backup = (() => {
    const MAX_BACKUPS = 3;
    const STORAGE_KEY = 'backups';
    const LAST_EXPORT_KEY = 'lastExportTime';
    const DEFAULT_EXPORT_INTERVAL_DAYS = 7;

    /**
     * 创建备份快照（在数据变更前调用）
     */
    async function createSnapshot(currentAccounts, reason) {
        if (!currentAccounts || Object.keys(currentAccounts).length === 0) return;

        try {
            var result = await chrome.storage.local.get(STORAGE_KEY);
            var backups = result[STORAGE_KEY] || [];

            var snapshot = {
                id: 'bak_' + Date.now(),
                timestamp: Date.now(),
                reason: reason || '数据变更',
                data: JSON.parse(JSON.stringify(currentAccounts)),
                domainCount: Object.keys(currentAccounts).length,
                accountCount: 0
            };

            var domains = Object.keys(currentAccounts);
            for (var i = 0; i < domains.length; i++) {
                snapshot.accountCount += (currentAccounts[domains[i]] || []).length;
            }

            if (backups.length > 0) {
                var latest = backups[0];
                if (JSON.stringify(latest.data) === JSON.stringify(snapshot.data)) {
                    return;
                }
            }

            backups.unshift(snapshot);
            if (backups.length > MAX_BACKUPS) {
                backups = backups.slice(0, MAX_BACKUPS);
            }

            await chrome.storage.local.set({ backups: backups });
        } catch (error) {
            console.error('创建备份失败:', error);
        }
    }

    /**
     * 获取所有备份列表
     */
    async function getBackups() {
        var result = await chrome.storage.local.get(STORAGE_KEY);
        return result[STORAGE_KEY] || [];
    }

    /**
     * 恢复指定备份
     */
    async function restore(backupId) {
        try {
            var backups = await getBackups();
            var target = null;
            for (var i = 0; i < backups.length; i++) {
                if (backups[i].id === backupId) {
                    target = backups[i];
                    break;
                }
            }

            if (!target) {
                return { success: false, error: '备份不存在' };
            }

            var currentResult = await chrome.storage.local.get('accounts');
            var currentAccounts = currentResult.accounts || {};
            if (Object.keys(currentAccounts).length > 0) {
                await createSnapshot(currentAccounts, '恢复前自动备份');
            }

            await chrome.storage.local.set({ accounts: JSON.parse(JSON.stringify(target.data)) });
            return { success: true };
        } catch (error) {
            console.error('恢复备份失败:', error);
            return { success: false, error: '恢复失败: ' + error.message };
        }
    }

    /**
     * 删除指定备份
     */
    async function deleteBackup(backupId) {
        var backups = await getBackups();
        backups = backups.filter(function(b) { return b.id !== backupId; });
        await chrome.storage.local.set({ backups: backups });
    }

    /**
     * 自动导出数据到下载文件夹
     * 使用 chrome.downloads API，无需用户交互
     */
    async function autoExportToFile() {
        try {
            var result = await chrome.storage.local.get(['accounts', 'securitySettings']);
            var accounts = result.accounts || {};
            var settings = result.securitySettings || {};

            if (Object.keys(accounts).length === 0) {
                return { success: false, error: '没有数据可导出' };
            }

            var json = JSON.stringify(accounts, null, 2);
            var blob = new Blob([json], { type: 'application/json' });
            var url = URL.createObjectURL(blob);

            var dateStr = new Date().toISOString().slice(0, 10);
            var filename = 'auto-fill-backup-' + dateStr + '.json';
            var exportDir = (settings.exportDir || 'AutoFillBackup').replace(/[\\/:*?"<>|]/g, '');

            var downloadId = await chrome.downloads.download({
                url: url,
                filename: exportDir + '/' + filename,
                saveAs: false,
                conflictAction: 'uniquify'
            });

            // 记录导出时间
            await chrome.storage.local.set({ lastExportTime: Date.now() });

            // 清理 blob URL
            setTimeout(function() { URL.revokeObjectURL(url); }, 5000);

            return { success: true, filename: exportDir + '/' + filename };
        } catch (error) {
            console.error('自动导出失败:', error);
            return { success: false, error: error.message };
        }
    }

    /**
     * 检查是否需要提醒备份
     * @returns {{ needed: boolean, daysSince: number }}
     */
    async function checkBackupReminder() {
        var result = await chrome.storage.local.get([LAST_EXPORT_KEY, 'accounts', 'securitySettings', 'backupReminderDismissed']);
        var lastExport = result.lastExportTime || 0;
        var accounts = result.accounts || {};
        var settings = result.securitySettings || {};
        var dismissed = result.backupReminderDismissed || 0;

        // 没有账号数据则不需要提醒
        if (Object.keys(accounts).length === 0) {
            return { needed: false, daysSince: 0 };
        }

        // 今天已关闭过提醒，不再弹出
        if (dismissed && new Date(dismissed).toDateString() === new Date().toDateString()) {
            return { needed: false, daysSince: 0 };
        }

        var intervalDays = settings.exportIntervalDays || DEFAULT_EXPORT_INTERVAL_DAYS;
        var daysSince = lastExport ? Math.floor((Date.now() - lastExport) / (1000 * 60 * 60 * 24)) : 999;

        return {
            needed: daysSince >= intervalDays,
            daysSince: daysSince
        };
    }

    /**
     * 获取上次导出时间
     */
    async function getLastExportTime() {
        var result = await chrome.storage.local.get(LAST_EXPORT_KEY);
        return result[LAST_EXPORT_KEY] || null;
    }

    /**
     * 格式化时间
     */
    function formatTime(timestamp) {
        var date = new Date(timestamp);
        var y = date.getFullYear();
        var m = (date.getMonth() + 1).toString().padStart(2, '0');
        var d = date.getDate().toString().padStart(2, '0');
        var h = date.getHours().toString().padStart(2, '0');
        var min = date.getMinutes().toString().padStart(2, '0');
        var s = date.getSeconds().toString().padStart(2, '0');
        return y + '-' + m + '-' + d + ' ' + h + ':' + min + ':' + s;
    }

    return {
        createSnapshot,
        getBackups,
        restore,
        deleteBackup,
        autoExportToFile,
        checkBackupReminder,
        getLastExportTime,
        formatTime,
        MAX_BACKUPS,
        DEFAULT_EXPORT_INTERVAL_DAYS
    };
})();
