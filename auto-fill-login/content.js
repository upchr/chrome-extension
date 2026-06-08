/**
 * content.js - 页面注入脚本
 * 负责识别登录表单、自动填写、触发事件、自动提交、元素拾取等页面内操作
 */

/* ========== 防重复注入守卫 ========== */
if (window.__autoFillContentLoaded) {
    // 已加载过，不重复初始化
} else {
    window.__autoFillContentLoaded = true;

/* ========== 消息监听 ========== */
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    switch (message.action) {
        case 'fillForm':
            fillAndOptionallySubmit(message.data);
            sendResponse({ success: true, message: '填写指令已执行' });
            break;

        case 'quickFill':
            quickFill();
            break;

        case 'detectForm':
            sendResponse({ hasForm: detectLoginForm() });
            break;

        case 'autoSubmit':
            sendResponse(clickSubmitButton());
            break;

        case 'startPicking':
            startElementPicker();
            sendResponse({ success: true });
            break;
    }
});

/* ========== 元素拾取器 ========== */

let pickerState = null; // { step: 'username'|'password'|'submit', selectors: {} }

/**
 * 启动元素拾取器
 * 引导用户依次选择：用户名框 → 密码框 → 登录按钮
 */
function startElementPicker() {
    pickerState = {
        step: 'username',
        selectors: {}
    };

    // 注入拾取器样式
    injectPickerStyles();

    showPickerOverlay('请点击【用户名/账号输入框】', 1, 3);
    document.addEventListener('mouseover', onPickerHover, true);
    document.addEventListener('click', onPickerClick, true);
    document.addEventListener('keydown', onPickerEsc, true);
}

/**
 * 停止元素拾取器
 */
function stopElementPicker() {
    document.removeEventListener('mouseover', onPickerHover, true);
    document.removeEventListener('click', onPickerClick, true);
    document.removeEventListener('keydown', onPickerEsc, true);

    // 移除高亮
    const highlighted = document.querySelector('.auto-fill-picker-highlight');
    if (highlighted) highlighted.classList.remove('auto-fill-picker-highlight');

    // 移除遮罩
    const overlay = document.getElementById('auto-fill-picker-overlay');
    if (overlay) overlay.remove();

    // 移除样式
    const style = document.getElementById('auto-fill-picker-styles');
    if (style) style.remove();

    pickerState = null;
}

/**
 * 注入拾取器样式
 */
function injectPickerStyles() {
    if (document.getElementById('auto-fill-picker-styles')) return;

    const style = document.createElement('style');
    style.id = 'auto-fill-picker-styles';
    style.textContent = `
        .auto-fill-picker-highlight {
            outline: 3px solid #409eff !important;
            outline-offset: 2px !important;
            background-color: rgba(64, 158, 255, 0.1) !important;
            cursor: crosshair !important;
        }
        #auto-fill-picker-overlay {
            position: fixed;
            top: 0;
            left: 0;
            right: 0;
            z-index: 2147483646;
            pointer-events: none;
            display: flex;
            justify-content: center;
            padding-top: 12px;
        }
        .auto-fill-picker-bar {
            background: #409eff;
            color: #fff;
            padding: 10px 24px;
            border-radius: 0 0 12px 12px;
            font-size: 15px;
            font-weight: 600;
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            box-shadow: 0 4px 16px rgba(0, 0, 0, 0.2);
            pointer-events: auto;
            display: flex;
            align-items: center;
            gap: 16px;
        }
        .auto-fill-picker-bar .step-info {
            font-size: 12px;
            opacity: 0.85;
        }
        .auto-fill-picker-bar .cancel-btn {
            background: rgba(255,255,255,0.2);
            border: none;
            color: #fff;
            padding: 4px 12px;
            border-radius: 4px;
            cursor: pointer;
            font-size: 13px;
        }
        .auto-fill-picker-bar .cancel-btn:hover {
            background: rgba(255,255,255,0.3);
        }
    `;
    document.head.appendChild(style);
}

/**
 * 显示拾取器遮罩提示
 */
function showPickerOverlay(hint, step, total) {
    let overlay = document.getElementById('auto-fill-picker-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'auto-fill-picker-overlay';
        document.body.appendChild(overlay);
    }
    overlay.innerHTML = `
        <div class="auto-fill-picker-bar">
            <span>${hint}</span>
            <span class="step-info">(${step}/${total})</span>
            <button class="cancel-btn" id="pickerCancelBtn">取消</button>
        </div>
    `;
    document.getElementById('pickerCancelBtn').addEventListener('click', (e) => {
        e.stopPropagation();
        stopElementPicker();
        showPageToast('已取消选择');
    });
}

/**
 * 鼠标悬停高亮
 */
function onPickerHover(e) {
    // 移除之前的高亮
    const prev = document.querySelector('.auto-fill-picker-highlight');
    if (prev) prev.classList.remove('auto-fill-picker-highlight');

    // 高亮当前元素（排除拾取器自身）
    if (!e.target.closest('#auto-fill-picker-overlay')) {
        e.target.classList.add('auto-fill-picker-highlight');
    }
}

/**
 * 点击选择元素
 */
function onPickerClick(e) {
    e.preventDefault();
    e.stopPropagation();

    // 忽略拾取器自身元素
    if (e.target.closest('#auto-fill-picker-overlay')) return;

    // 移除高亮
    e.target.classList.remove('auto-fill-picker-highlight');

    const selector = generateSelector(e.target);

    if (pickerState.step === 'username') {
        pickerState.selectors.username = selector;
        pickerState.step = 'password';
        showPickerOverlay('✅ 用户名框已选中，请点击【密码输入框】', 2, 3);
    } else if (pickerState.step === 'password') {
        pickerState.selectors.password = selector;
        pickerState.step = 'submit';
        showPickerOverlay('✅ 密码框已选中，请点击【登录/提交按钮】', 3, 3);
    } else if (pickerState.step === 'submit') {
        pickerState.selectors.submit = selector;
        // 先保存 selectors 引用，再停止拾取器
        const savedSelectors = { ...pickerState.selectors };
        stopElementPicker();
        // 保存选择器到 temporary storage，打开 popup 时读取并预填
        chrome.storage.local.set({ tempSelectors: savedSelectors }, () => {
            showPageToast('✅ 已选择元素，正在打开插件保存...');
            // 发送消息让 background 打开 popup（由于 security 限制，popup 只能由用户交互触发）
            // 改为显示提示让用户手动打开 popup
            setTimeout(() => {
                showPageToast('💡 请点击插件图标填写账号密码保存');
            }, 1200);
        });
    }
}

/**
 * ESC 取消拾取
 */
function onPickerEsc(e) {
    if (e.key === 'Escape') {
        stopElementPicker();
        showPageToast('已取消选择', 'info');
    }
}

/**
 * 为元素生成唯一 CSS 选择器
 * @param {HTMLElement} el
 * @returns {string}
 */
function generateSelector(el) {
    // 优先使用 id
    if (el.id) {
        return '#' + CSS.escape(el.id);
    }

    // 使用 name 属性
    if (el.name) {
        const tag = el.tagName.toLowerCase();
        return tag + '[name="' + el.name + '"]';
    }

    // 使用 class + tag
    if (el.className && typeof el.className === 'string') {
        const tag = el.tagName.toLowerCase();
        const classes = el.className.trim().split(/\s+/)
            .filter(c => c && !c.startsWith('auto-fill-picker'))
            .slice(0, 2);
        if (classes.length > 0) {
            const selector = tag + '.' + classes.map(c => CSS.escape(c)).join('.');
            // 验证唯一性
            if (document.querySelectorAll(selector).length === 1) {
                return selector;
            }
        }
    }

    // 使用 nth-child 路径
    const path = [];
    let current = el;
    while (current && current !== document.body) {
        let selector = current.tagName.toLowerCase();
        if (current.id) {
            selector = '#' + CSS.escape(current.id);
            path.unshift(selector);
            break;
        }
        const parent = current.parentElement;
        if (parent) {
            const siblings = Array.from(parent.children);
            const index = siblings.indexOf(current) + 1;
            selector += ':nth-child(' + index + ')';
        }
        path.unshift(selector);
        current = parent;
    }

    return path.join(' > ');
}

/**
 * 选择完3个元素后，弹出内联表单让用户填写账号信息
 */
/* ========== 登录表单识别 ========== */

function detectLoginForm() {
    return findPasswordInput() !== null;
}

function findPasswordInput() {
    const passwordInputs = document.querySelectorAll('input[type="password"]');
    if (passwordInputs.length > 0) return passwordInputs[0];

    const allInputs = document.querySelectorAll('input');
    for (const input of allInputs) {
        const autocomplete = (input.getAttribute('autocomplete') || '').toLowerCase();
        if (autocomplete.includes('password')) return input;
    }

    for (const input of allInputs) {
        const name = (input.name || '').toLowerCase();
        const id = (input.id || '').toLowerCase();
        if (name.includes('password') || name.includes('passwd') || name.includes('pwd') ||
            id.includes('password') || id.includes('passwd') || id.includes('pwd')) {
            return input;
        }
    }

    return null;
}

function findUsernameInput(passwordInput) {
    const form = passwordInput.closest('form');
    if (form) {
        const usernameInput = findUsernameInContainer(form, passwordInput);
        if (usernameInput) return usernameInput;
    }

    const container = passwordInput.closest('div, section, main, article') || document.body;
    const usernameInput = findUsernameInContainer(container, passwordInput);
    if (usernameInput) return usernameInput;

    return findUsernameGlobal();
}

function findUsernameInContainer(container, excludeInput) {
    const inputs = container.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="checkbox"]):not([type="radio"]):not([type="password"])');

    const priorities = [
        { check: (el) => el.type === 'email', weight: 10 },
        { check: (el) => el.type === 'tel', weight: 8 },
        { check: (el) => el.type === 'text', weight: 5 },
        { check: (el) => (el.getAttribute('autocomplete') || '').toLowerCase().includes('email'), weight: 10 },
        { check: (el) => (el.getAttribute('autocomplete') || '').toLowerCase().includes('username'), weight: 9 },
        { check: (el) => (el.getAttribute('autocomplete') || '').toLowerCase().includes('tel'), weight: 8 },
        { check: (el) => /email|mail/i.test(el.name || el.id || ''), weight: 8 },
        { check: (el) => /user|login|account/i.test(el.name || el.id || ''), weight: 7 },
        { check: (el) => /phone|mobile|tel/i.test(el.name || el.id || ''), weight: 6 },
        { check: (el) => /邮箱|email|邮件/i.test(el.placeholder || ''), weight: 8 },
        { check: (el) => /用户名|username|账号/i.test(el.placeholder || ''), weight: 7 },
        { check: (el) => /手机|phone|tel/i.test(el.placeholder || ''), weight: 6 },
    ];

    let bestMatch = null;
    let bestWeight = 0;

    for (const input of inputs) {
        if (input === excludeInput) continue;
        let totalWeight = 0;
        for (const priority of priorities) {
            if (priority.check(input)) totalWeight += priority.weight;
        }
        if (input.compareDocumentPosition(excludeInput) & Node.DOCUMENT_POSITION_FOLLOWING) {
            totalWeight += 3;
        }
        if (totalWeight > bestWeight) {
            bestWeight = totalWeight;
            bestMatch = input;
        }
    }

    return bestMatch;
}

function findUsernameGlobal() {
    const inputs = document.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="checkbox"]):not([type="radio"]):not([type="password"])');

    for (const input of inputs) {
        const name = (input.name || '').toLowerCase();
        const id = (input.id || '').toLowerCase();
        const type = input.type.toLowerCase();
        const placeholder = (input.placeholder || '').toLowerCase();

        if (type === 'email' || name.includes('email') || id.includes('email') ||
            name.includes('user') || id.includes('user') ||
            name.includes('login') || id.includes('login') ||
            placeholder.includes('邮箱') || placeholder.includes('email') ||
            placeholder.includes('用户名') || placeholder.includes('username')) {
            return input;
        }
    }

    for (const input of inputs) {
        if (input.type === 'text' || input.type === 'email' || input.type === 'tel') return input;
    }

    return null;
}

/* ========== 自动填写逻辑 ========== */

/**
 * 填写登录表单，优先使用自定义选择器，有兜底保护
 * @param {Object} data - { username, password, autoSubmit, selectors }
 */
function fillAndOptionallySubmit(data) {
    let usernameInput = null;
    let passwordInput = null;
    let submitBtn = null;
    let usedSelectors = false;

    // 优先使用自定义选择器
    if (data.selectors) {
        if (data.selectors.username) {
            const el = document.querySelector(data.selectors.username);
            if (el && isInDOM(el)) usernameInput = el;
        }
        if (data.selectors.password) {
            const el = document.querySelector(data.selectors.password);
            if (el && isInDOM(el)) passwordInput = el;
        }
        if (data.selectors.submit) {
            const el = document.querySelector(data.selectors.submit);
            if (el && isInDOM(el) && isVisible(el)) submitBtn = el;
        }
    }

    // 兜底1：如果自定义选择器找到了元素，使用之
    if (usernameInput || passwordInput || submitBtn) {
        usedSelectors = true;
    }

    // 兜底2：自定义选择器失效时，降级到自动识别
    if (!passwordInput) {
        passwordInput = findPasswordInput();
    }
    if (!usernameInput && passwordInput) {
        usernameInput = findUsernameInput(passwordInput);
    }

    if (!passwordInput) {
        showPageToast('未找到密码输入框');
        return;
    }

    // 填写用户名
    if (usernameInput && data.username) {
        setNativeValue(usernameInput, data.username);
        highlightInput(usernameInput);
    }

    // 填写密码
    setNativeValue(passwordInput, data.password);
    highlightInput(passwordInput);

    // 自动提交
    if (data.autoSubmit) {
        setTimeout(() => {
            let result;
            // 优先点击自定义选择的按钮
            if (submitBtn && isVisible(submitBtn)) {
                submitBtn.click();
                result = { success: true, message: '已点击登录按钮' };
            } else {
                result = clickSubmitButton();
            }

            if (result.success) {
                showPageToast('已填写并自动提交登录', 'success');
            } else {
                showPageToast('已填写，未找到提交按钮请手动点击', 'warning');
            }
        }, 1000);
    } else {
        const msg = usedSelectors
            ? (usernameInput ? '已按选择器填写用户名和密码' : '已按选择器填写密码')
            : (usernameInput ? '已自动填写用户名和密码' : '已自动填写密码');
        showPageToast(msg, 'success');
    }
}

/**
 * 设置输入框的值并触发原生事件
 * 兼容 React/Vue/Naive UI 等框架的受控组件
 */
function setNativeValue(element, value) {
    element.focus();
    element.dispatchEvent(new FocusEvent('focus', { bubbles: true }));

    const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype, 'value'
    ).set;
    nativeInputValueSetter.call(element, value);

    element.value = value;

    element.dispatchEvent(new InputEvent('input', {
        bubbles: true,
        cancelable: true,
        inputType: 'insertText',
        data: value
    }));

    element.dispatchEvent(new Event('change', { bubbles: true }));

    element.dispatchEvent(new CompositionEvent('compositionend', {
        bubbles: true,
        data: value
    }));

    element.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
}

function highlightInput(element) {
    element.style.transition = 'background-color 0.3s ease, border-color 0.3s ease';
    element.style.backgroundColor = 'rgba(64, 158, 255, 0.15)';
    element.style.borderColor = '#409eff';
    setTimeout(() => {
        element.style.backgroundColor = '';
        element.style.borderColor = '';
    }, 2000);
}

/* ========== 自动提交逻辑 ========== */

function clickSubmitButton() {
    const passwordInput = findPasswordInput();
    if (!passwordInput) return { success: false, message: '未找到密码输入框' };

    const form = passwordInput.closest('form');
    if (form) {
        const submitBtn = form.querySelector('button[type="submit"], input[type="submit"]');
        if (submitBtn && isVisible(submitBtn)) {
            submitBtn.click();
            return { success: true, message: '已点击提交按钮' };
        }

        const formButtons = form.querySelectorAll('button, input[type="button"], div[role="button"]');
        for (const btn of formButtons) {
            const text = (btn.textContent || btn.value || '').trim().toLowerCase();
            if (isLoginKeyword(text) && isVisible(btn)) {
                btn.click();
                return { success: true, message: '已点击登录按钮' };
            }
        }
    }

    const container = passwordInput.closest('div, section, main, article') || document.body;
    const containerButtons = container.querySelectorAll('button, input[type="button"], div[role="button"]');
    for (const btn of containerButtons) {
        const text = (btn.textContent || btn.value || '').trim().toLowerCase();
        if (isLoginKeyword(text) && isVisible(btn)) {
            btn.click();
            return { success: true, message: '已点击登录按钮' };
        }
    }

    const loginBtn = findSubmitButton();
    if (loginBtn) {
        loginBtn.click();
        return { success: true, message: '已点击登录按钮' };
    }

    return { success: false, message: '未找到提交按钮' };
}

function isLoginKeyword(text) {
    const keywords = ['登录', '登陆', '登 录', 'sign in', 'login', 'log in', 'submit', '提交', '确定', '下一步', 'next'];
    return keywords.some(kw => text.includes(kw));
}

function findSubmitButton() {
    const selectors = [
        'button[type="submit"]', 'input[type="submit"]',
        'button.login-btn', 'button.submit-btn', 'button.btn-primary',
        'button[class*="login"]', 'button[class*="submit"]',
    ];
    for (const selector of selectors) {
        const btn = document.querySelector(selector);
        if (btn && isVisible(btn)) return btn;
    }

    const allButtons = document.querySelectorAll('button, input[type="button"], a[class*="btn"], div[class*="btn"]');
    for (const btn of allButtons) {
        const text = (btn.textContent || btn.value || '').trim().toLowerCase();
        if (isLoginKeyword(text) && isVisible(btn)) return btn;
    }

    return null;
}

function isVisible(el) {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden' &&
           style.opacity !== '0' && el.offsetWidth > 0 && el.offsetHeight > 0;
}

/**
 * 检查元素是否在 DOM 中（未被移除）
 * @param {HTMLElement} el
 * @returns {boolean}
 */
function isInDOM(el) {
    if (!el) return false;
    return document.body.contains(el);
}

/* ========== 快捷键快速填写 ========== */

async function quickFill() {
    try {
        const domain = window.location.hostname || window.location.href;
        const result = await chrome.storage.local.get(['accounts', 'settings']);
        const accounts = result.accounts || {};
        const settings = result.settings || {};
        const domainAccounts = accounts[domain] || [];

        if (domainAccounts.length > 0) {
            const account = domainAccounts[0];
            fillAndOptionallySubmit({
                username: account.username,
                password: account.password,
                autoSubmit: settings.autoSubmit || false,
                selectors: account.selectors || null
            });
        } else {
            showPageToast('未找到当前网站的保存账号');
        }
    } catch (error) {
        console.error('快捷填写失败:', error);
    }
}

/* ========== 页面内 Toast 提示 ========== */

function showPageToast(message, type = 'info', duration = 2500) {
    const existingToast = document.getElementById('auto-fill-toast');
    if (existingToast) existingToast.remove();

    // 根据类型设置样式
    let bgColor = '#333';
    let icon = '';
    if (type === 'success') { bgColor = '#4caf50'; icon = '✅ '; }
    if (type === 'warning') { bgColor = '#ff9800'; icon = '⚠️ '; }
    if (type === 'error') { bgColor = '#f44336'; icon = '❌ '; }

    const toast = document.createElement('div');
    toast.id = 'auto-fill-toast';
    toast.textContent = icon + message;
    toast.style.cssText = `
        position: fixed; top: 20px; left: 50%;
        transform: translateX(-50%) translateY(-100px);
        background: ${bgColor}; color: #fff; padding: 12px 24px;
        border-radius: 8px; font-size: 14px; z-index: 2147483647;
        transition: transform 0.3s ease;
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.2);
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        display: flex; align-items: center; gap: 8px;
    `;
    document.body.appendChild(toast);
    requestAnimationFrame(() => { toast.style.transform = 'translateX(-50%) translateY(0)'; });
    setTimeout(() => {
        toast.style.transform = 'translateX(-50%) translateY(-100px)';
        setTimeout(() => toast.remove(), 300);
    }, duration);
}

/* ========== 动态表单监听 ========== */

const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
            if (node.nodeType === Node.ELEMENT_NODE) {
                if (node.tagName === 'INPUT' && node.type === 'password') {
                    chrome.runtime.sendMessage({ action: 'formDetected', hasForm: true }).catch(() => {});
                    return;
                }
                const passwordInputs = node.querySelectorAll && node.querySelectorAll('input[type="password"]');
                if (passwordInputs && passwordInputs.length > 0) {
                    chrome.runtime.sendMessage({ action: 'formDetected', hasForm: true }).catch(() => {});
                    return;
                }
            }
        }
    }
});

// 确保 document.body 存在后再启动观察
if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true });
} else {
    document.addEventListener('DOMContentLoaded', () => {
        observer.observe(document.body, { childList: true, subtree: true });
    });
}

} // end of 防重复注入守卫 else 块
