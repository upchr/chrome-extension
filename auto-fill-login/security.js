/**
 * security.js - 主密码验证、会话管理、防暴力破解
 * popup.js 和 options.js 共用
 */

const Security = (() => {
    // 默认会话超时（分钟）
    const DEFAULT_TIMEOUT = 5;
    // 最大失败次数
    const MAX_FAILED_ATTEMPTS = 5;
    // 锁定时长（秒），随失败次数递增
    const BASE_LOCK_DURATION = 30;

    /**
     * SHA-256 哈希
     */
    async function sha256(text) {
        const encoder = new TextEncoder();
        const data = encoder.encode(text + '__auto_fill_salt__');
        const hashBuffer = await crypto.subtle.digest('SHA-256', data);
        const hashArray = Array.from(new Uint8Array(hashBuffer));
        return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    }

    /**
     * 检查是否已设置主密码
     */
    async function isMasterPasswordSet() {
        const result = await chrome.storage.local.get('masterPasswordHash');
        return !!result.masterPasswordHash;
    }

    /**
     * 设置主密码（首次或修改）
     */
    async function setMasterPassword(password) {
        const hash = await sha256(password);
        await chrome.storage.local.set({
            masterPasswordHash: hash,
            lockSettings: {
                failedAttempts: 0,
                lockedUntil: null
            }
        });
    }

    /**
     * 验证主密码
     * @returns {{ success: boolean, error?: string }}
     */
    async function verifyMasterPassword(password) {
        // 检查是否被锁定
        const lockResult = await chrome.storage.local.get('lockSettings');
        const lock = lockResult.lockSettings || { failedAttempts: 0, lockedUntil: null };

        if (lock.lockedUntil && Date.now() < lock.lockedUntil) {
            const remainSeconds = Math.ceil((lock.lockedUntil - Date.now()) / 1000);
            return { success: false, error: `已锁定，请 ${remainSeconds} 秒后重试` };
        }

        // 比对哈希
        const hash = await sha256(password);
        const result = await chrome.storage.local.get('masterPasswordHash');

        if (hash === result.masterPasswordHash) {
            // 验证成功，重置失败计数
            await chrome.storage.local.set({
                lockSettings: { failedAttempts: 0, lockedUntil: null }
            });
            // 开启会话
            await startSession();
            return { success: true };
        } else {
            // 验证失败，增加计数
            lock.failedAttempts = (lock.failedAttempts || 0) + 1;

            if (lock.failedAttempts >= MAX_FAILED_ATTEMPTS) {
                // 锁定：时间随失败次数递增
                const lockDuration = BASE_LOCK_DURATION * Math.ceil(lock.failedAttempts / MAX_FAILED_ATTEMPTS);
                lock.lockedUntil = Date.now() + lockDuration * 1000;
            }

            await chrome.storage.local.set({ lockSettings: lock });

            const remaining = MAX_FAILED_ATTEMPTS - lock.failedAttempts;
            if (remaining <= 0) {
                return { success: false, error: `密码错误次数过多，已临时锁定` };
            }
            return { success: false, error: `密码错误，还剩 ${remaining} 次机会` };
        }
    }

    /**
     * 开启会话
     */
    async function startSession() {
        const settingsResult = await chrome.storage.local.get('securitySettings');
        const settings = settingsResult.securitySettings || {};
        const timeout = settings.sessionTimeout || DEFAULT_TIMEOUT;

        await chrome.storage.local.set({
            sessionExpiry: Date.now() + timeout * 60 * 1000
        });
    }

    /**
     * 检查会话是否有效
     */
    async function isSessionValid() {
        const result = await chrome.storage.local.get('sessionExpiry');
        if (!result.sessionExpiry) return false;
        return Date.now() < result.sessionExpiry;
    }

    /**
     * 锁定（清除会话）
     */
    async function lock() {
        await chrome.storage.local.remove('sessionExpiry');
    }

    /**
     * 获取安全设置
     */
    async function getSettings() {
        const result = await chrome.storage.local.get('securitySettings');
        return result.securitySettings || { sessionTimeout: DEFAULT_TIMEOUT };
    }

    /**
     * 保存安全设置
     */
    async function saveSettings(settings) {
        await chrome.storage.local.set({ securitySettings: settings });
    }

    /**
     * 修改主密码（需验证旧密码）
     */
    async function changeMasterPassword(oldPassword, newPassword) {
        const verifyResult = await verifyMasterPassword(oldPassword);
        if (!verifyResult.success) {
            return { success: false, error: '旧密码验证失败：' + verifyResult.error };
        }
        await setMasterPassword(newPassword);
        return { success: true };
    }

    return {
        isMasterPasswordSet,
        setMasterPassword,
        verifyMasterPassword,
        isSessionValid,
        startSession,
        lock,
        getSettings,
        saveSettings,
        changeMasterPassword,
        DEFAULT_TIMEOUT
    };
})();
