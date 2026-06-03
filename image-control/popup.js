// 当前状态
let currentState = {
  total: 0,
  visible: 0,
  hidden: 0,
  isHideMode: false
};

let isUpdating = false;
let messageListener = null;

// 更新UI显示
function updateUI() {
  const totalEl = document.getElementById('totalCount');
  const visibleEl = document.getElementById('visibleCount');
  const hiddenEl = document.getElementById('hiddenCount');
  const toggleBtn = document.getElementById('toggle');
  const progressFill = document.getElementById('progressFill');
  const statusDiv = document.getElementById('status');
  
  if (totalEl) totalEl.textContent = currentState.total;
  if (visibleEl) visibleEl.textContent = currentState.visible;
  if (hiddenEl) hiddenEl.textContent = currentState.hidden;
  
  // 更新进度条
  if (progressFill && currentState.total > 0) {
    const percent = (currentState.visible / currentState.total) * 100;
    progressFill.style.width = `${percent}%`;
  }
  
  // 更新Toggle按钮
  if (toggleBtn) {
    if (currentState.isHideMode) {
      toggleBtn.textContent = '🔄 显示图片';
      toggleBtn.style.background = '#28a745';
    } else {
      toggleBtn.textContent = '🔄 隐藏图片';
      toggleBtn.style.background = '#007bff';
    }
  }
  
  // 更新状态文字
  if (statusDiv && !isUpdating) {
    if (currentState.isHideMode && currentState.hidden > 0) {
      statusDiv.innerHTML = `📊 已隐藏 ${currentState.hidden}/${currentState.total} 张图片`;
    } else if (!currentState.isHideMode && currentState.visible > 0) {
      statusDiv.innerHTML = `📊 显示 ${currentState.visible}/${currentState.total} 张图片`;
    } else if (currentState.total === 0) {
      statusDiv.innerHTML = `📊 页面无图片`;
    }
  }
}

// 请求状态更新
async function requestStateUpdate() {
  if (isUpdating) return;
  isUpdating = true;
  
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) {
      isUpdating = false;
      return;
    }
    
    chrome.tabs.sendMessage(tab.id, { action: 'getState' }, (response) => {
      if (response && response.success) {
        const oldState = { ...currentState };
        currentState = {
          total: response.total,
          visible: response.visible,
          hidden: response.hidden,
          isHideMode: response.isHideMode
        };
        
        // 只有真正变化时才更新UI
        if (oldState.total !== currentState.total ||
            oldState.visible !== currentState.visible ||
            oldState.isHideMode !== currentState.isHideMode) {
          updateUI();
        }
      }
      isUpdating = false;
    });
  } catch (error) {
    isUpdating = false;
  }
}

// 监听来自content script的状态更新
function setupMessageListener() {
  if (messageListener) {
    chrome.runtime.onMessage.removeListener(messageListener);
  }
  
  messageListener = (message, sender, sendResponse) => {
    if (message.type === 'statusUpdate') {
      const oldState = { ...currentState };
      currentState = {
        total: message.total,
        visible: message.visible,
        hidden: message.hidden,
        isHideMode: message.isHideMode
      };
      
      // 只有真正变化时才更新UI
      if (oldState.total !== currentState.total ||
          oldState.visible !== currentState.visible ||
          oldState.hidden !== currentState.hidden ||
          oldState.isHideMode !== currentState.isHideMode) {
        updateUI();
      }
    }
  };
  
  chrome.runtime.onMessage.addListener(messageListener);
}

// 发送命令
function sendCommand(action) {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (!tabs[0]?.id) {
      updateStatus('❌ 无法获取当前标签页', false);
      return;
    }
    
    chrome.tabs.sendMessage(tabs[0].id, { action: action }, (response) => {
      if (chrome.runtime.lastError) {
        updateStatus('❌ 请刷新页面后重试', false);
      } else if (response?.success) {
        const statusMsg = {
          'hide': '🙈 已隐藏图片',
          'show': '🐵 已显示图片',
          'toggle': '🔄 已切换'
        };
        updateStatus(statusMsg[action] || '✅ 完成', true);
        // 延迟请求最新状态
        setTimeout(() => requestStateUpdate(), 100);
      }
    });
  });
}

// 更新临时状态提示
function updateStatus(message, isSuccess = true) {
  const statusDiv = document.getElementById('tempStatus');
  if (statusDiv) {
    statusDiv.textContent = message;
    statusDiv.style.color = isSuccess ? '#28a745' : '#dc3545';
    setTimeout(() => {
      if (statusDiv.textContent === message) {
        statusDiv.textContent = '';
      }
    }, 1500);
  }
}

// 手动刷新
function refreshStats() {
  updateStatus('🔄 刷新中...', true);
  requestStateUpdate();
}

// 绑定按钮事件
document.addEventListener('DOMContentLoaded', () => {
  const hideBtn = document.getElementById('hide');
  const showBtn = document.getElementById('show');
  const toggleBtn = document.getElementById('toggle');
  const refreshBtn = document.getElementById('refresh');
  
  if (hideBtn) hideBtn.onclick = () => sendCommand('hide');
  if (showBtn) showBtn.onclick = () => sendCommand('show');
  if (toggleBtn) toggleBtn.onclick = () => sendCommand('toggle');
  if (refreshBtn) refreshBtn.onclick = () => refreshStats();
  
  // 设置消息监听
  setupMessageListener();
  
  // 请求初始状态
  requestStateUpdate();
  
  // 每2秒静默更新一次（但不触发UI闪烁）
  setInterval(() => {
    requestStateUpdate();
  }, 2000);
});

// 清理
window.addEventListener('unload', () => {
  if (messageListener) {
    chrome.runtime.onMessage.removeListener(messageListener);
  }
});