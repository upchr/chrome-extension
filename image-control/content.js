// 图片控制器 - 常驻脚本（完整修复版）
(function() {
  'use strict';
  
  let isHideMode = false;
  let observer = null;
  const originalDisplays = new Map();
  
  // 防抖定时器
  let updateTimer = null;
  let lastSentStats = { total: 0, visible: 0, hidden: 0 };
  
  // 获取图片总数
  function getImageCount() {
    return document.querySelectorAll('img').length;
  }
  
  // 获取可见图片数量（使用实际渲染状态）
  function getVisibleImageCount() {
    let visibleCount = 0;
    const images = document.querySelectorAll('img');
    for (const img of images) {
      // 使用更准确的可见性判断
      const style = getComputedStyle(img);
      if (style.display !== 'none' && style.visibility !== 'hidden' && img.offsetParent !== null) {
        visibleCount++;
      }
    }
    return visibleCount;
  }
  
  // 获取隐藏图片数量
  function getHiddenImageCount() {
    return getImageCount() - getVisibleImageCount();
  }
  
  // 检查统计是否真正变化
  function hasStatsChanged(total, visible, hidden) {
    const changed = lastSentStats.total !== total || 
                    lastSentStats.visible !== visible || 
                    lastSentStats.hidden !== hidden;
    if (changed) {
      lastSentStats = { total, visible, hidden };
    }
    return changed;
  }
  
  // 发送状态更新（带防抖和去重）
  function sendStatusUpdate(immediate = false) {
    // 清除之前的定时器
    if (updateTimer) clearTimeout(updateTimer);
    
    const doSend = () => {
      const total = getImageCount();
      const visible = getVisibleImageCount();
      const hidden = getHiddenImageCount();
      
      // 只在状态真正变化时发送
      if (hasStatsChanged(total, visible, hidden)) {
        chrome.runtime.sendMessage({
          type: 'statusUpdate',
          total: total,
          visible: visible,
          hidden: hidden,
          isHideMode: isHideMode
        }).catch(() => {});
      }
    };
    
    if (immediate) {
      doSend();
    } else {
      updateTimer = setTimeout(doSend, 150);
    }
  }
  
  // 隐藏单张图片
  function hideSingleImage(img) {
    if (!originalDisplays.has(img)) {
      originalDisplays.set(img, img.style.display || '');
    }
    img.style.display = 'none';
  }
  
  // 显示单张图片
  function showSingleImage(img) {
    const original = originalDisplays.get(img);
    img.style.display = original !== undefined ? original : '';
  }
  
  // 隐藏所有图片
  function hideAllImages() {
    const images = document.querySelectorAll('img');
    images.forEach(img => hideSingleImage(img));
    isHideMode = true;
    // 立即发送状态，但延迟一下让DOM更新
    setTimeout(() => sendStatusUpdate(true), 50);
    console.log(`[Image Control] 已隐藏 ${images.length} 张图片`);
  }
  
  // 显示所有图片
  function showAllImages() {
    const images = document.querySelectorAll('img');
    images.forEach(img => showSingleImage(img));
    isHideMode = false;
    setTimeout(() => sendStatusUpdate(true), 50);
    console.log(`[Image Control] 已显示 ${images.length} 张图片`);
  }
  
  // 切换模式
  function toggleImages() {
    if (isHideMode) {
      showAllImages();
    } else {
      hideAllImages();
    }
  }
  
  // 监听并自动隐藏新图片（这是关键！）
  function setupObserver() {
    if (observer) observer.disconnect();
    
    let pendingUpdate = false;
    
    observer = new MutationObserver((mutations) => {
      let hasNewImages = false;
      
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (node.nodeType === 1) { // 元素节点
            // 检查节点本身是否是图片
            if (node.tagName === 'IMG') {
              if (isHideMode) {
                hideSingleImage(node);
                hasNewImages = true;
              }
            }
            // 检查节点内的所有图片
            if (node.querySelectorAll) {
              const newImages = node.querySelectorAll('img');
              if (newImages.length > 0) {
                if (isHideMode) {
                  newImages.forEach(img => hideSingleImage(img));
                  hasNewImages = true;
                }
              }
            }
          }
        }
      }
      
      // 有新图片且处于隐藏模式时，更新统计
      if (hasNewImages && isHideMode) {
        // 避免频繁更新，使用requestAnimationFrame
        if (!pendingUpdate) {
          pendingUpdate = true;
          requestAnimationFrame(() => {
            sendStatusUpdate();
            pendingUpdate = false;
          });
        }
      }
    });
    
    const target = document.body || document.documentElement;
    if (!target) {
      console.warn('[Image Control] document.body 不可用，等待 DOMContentLoaded');
      document.addEventListener('DOMContentLoaded', () => setupObserver());
      return;
    }
    
    observer.observe(target, {
      childList: true,
      subtree: true
    });
    
    console.log('[Image Control] 监听器已启动');
  }
  
  // 监听来自 popup 的消息
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    switch(request.action) {
      case 'hide':
        hideAllImages();
        setupObserver(); // 确保监听器运行
        sendResponse({success: true});
        break;
      case 'show':
        showAllImages();
        sendResponse({success: true});
        break;
      case 'toggle':
        toggleImages();
        if (isHideMode) {
          setupObserver();
        }
        sendResponse({success: true});
        break;
      case 'getState':
        sendResponse({
          success: true,
          isHideMode: isHideMode,
          total: getImageCount(),
          visible: getVisibleImageCount(),
          hidden: getHiddenImageCount()
        });
        break;
    }
    return true;
  });
  
  // 页面变化时更新统计（但不要太频繁）
  function watchPageChanges() {
    // 监听页面滚动（懒加载图片）
    let scrollTimer;
    window.addEventListener('scroll', () => {
      if (isHideMode) {
        if (scrollTimer) clearTimeout(scrollTimer);
        scrollTimer = setTimeout(() => {
          // 滚动停止后，检查并隐藏新出现的图片
          const images = document.querySelectorAll('img');
          images.forEach(img => {
            if (getComputedStyle(img).display !== 'none') {
              // 新出现的图片需要隐藏
              hideSingleImage(img);
            }
          });
          sendStatusUpdate();
        }, 200);
      }
    });
    
    // 监听页面可见性变化（标签页切换）
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && isHideMode) {
        // 页面重新可见时，检查新图片
        const images = document.querySelectorAll('img');
        images.forEach(img => {
          if (getComputedStyle(img).display !== 'none') {
            hideSingleImage(img);
          }
        });
        sendStatusUpdate();
      }
    });
  }
  
  // 初始化
  function init() {
    setupObserver();
    watchPageChanges();
    
    // 页面加载完成后发送一次状态
    if (document.readyState === 'complete') {
      setTimeout(() => sendStatusUpdate(true), 100);
    } else {
      window.addEventListener('load', () => {
        setTimeout(() => sendStatusUpdate(true), 100);
      });
    }
  }
  
  init();
})();