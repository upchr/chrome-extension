/**
 * background.js - 后台服务脚本
 * 处理快捷键命令和 quickFill 消息转发
 */

/* ========== 快捷键命令处理 ========== */
chrome.commands.onCommand.addListener((command) => {
    if (command === 'fill-form') {
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
            if (tabs[0]) {
                chrome.tabs.sendMessage(tabs[0].id, { action: 'quickFill' });
            }
        });
    }
});

/* ========== 消息通信处理 ========== */
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'quickFill') {
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
            if (tabs[0]) {
                chrome.tabs.sendMessage(tabs[0].id, { action: 'quickFill' });
            }
        });
    }
});
