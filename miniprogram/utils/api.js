// miniprogram/utils/api.js
const localStore = require('./local-store');

// 短暂断网记忆窗口（5 秒），避免本地后端未启动时并发请求重复等待超时
let _offlineUntil = 0;

function getBaseUrl() {
  try {
    const app = getApp();
    return (app && app.globalData && app.globalData.apiBaseUrl) || 'http://127.0.0.1:8000';
  } catch (e) {
    return 'http://127.0.0.1:8000';
  }
}

function fallbackLocal(method, path, data, originalErrMsg) {
  try {
    const res = localStore.handle(method, path, data);
    return Promise.resolve(res);
  } catch (localErr) {
    return Promise.reject(new Error((localErr && localErr.message) || originalErrMsg || '请求失败'));
  }
}

function request(method, path, data = null) {
  if (Date.now() < _offlineUntil) {
    return fallbackLocal(method, path, data);
  }

  return new Promise((resolve, reject) => {
    const timeoutMs = path && path.indexOf('/api/ai/triage') === 0 ? 15000 : 3500;
    try {
      wx.request({
        url: `${getBaseUrl()}${path}`,
        method,
        data,
        timeout: timeoutMs,
        header: { 'Content-Type': 'application/json' },
        success(res) {
          try {
            if (res && res.statusCode >= 200 && res.statusCode < 300) {
              _offlineUntil = 0;
              resolve(res.data || {});
            } else if (res && res.statusCode >= 500) {
              _offlineUntil = Date.now() + 5000;
              fallbackLocal(method, path, data, `服务异常 (${res.statusCode})`).then(resolve).catch(reject);
            } else {
              const detail = res && res.data && typeof res.data === 'object' ? res.data.detail : '';
              reject(new Error(detail || `请求失败 (${res ? res.statusCode : 'unknown'})`));
            }
          } catch (err) {
            fallbackLocal(method, path, data, err && err.message).then(resolve).catch(reject);
          }
        },
        fail(err) {
          // 本地 FastAPI 未启动或网络不可达时，自动无缝切换至本地预置离线库
          _offlineUntil = Date.now() + 5000;
          fallbackLocal(method, path, data, err && err.errMsg).then(resolve).catch(reject);
        }
      });
    } catch (syncErr) {
      _offlineUntil = Date.now() + 5000;
      fallbackLocal(method, path, data, syncErr && syncErr.message).then(resolve).catch(reject);
    }
  });
}

function resolveMediaUrl(url) {
  if (!url || typeof url !== 'string') return '';
  if (
    url.startsWith('http://') ||
    url.startsWith('https://') ||
    url.startsWith('wxfile://') ||
    url.startsWith('/assets/')
  ) {
    return url;
  }
  if (url.startsWith('/uploads/')) {
    return `${getBaseUrl()}${url}`;
  }
  return url;
}

function uploadPhoto(filePath) {
  if (Date.now() < _offlineUntil) {
    return Promise.resolve({ url: filePath, full_url: filePath, localFallback: true });
  }
  return new Promise((resolve) => {
    try {
      wx.uploadFile({
        url: `${getBaseUrl()}/api/upload`,
        filePath,
        name: 'file',
        timeout: 6000,
        success(res) {
          try {
            const parsed = typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
            if (res.statusCode >= 200 && res.statusCode < 300 && parsed && parsed.url) {
              resolve(parsed);
              return;
            }
          } catch (e) {
            // fallback to local temp file
          }
          resolve({ url: filePath, full_url: filePath, localFallback: true });
        },
        fail() {
          _offlineUntil = Date.now() + 5000;
          resolve({ url: filePath, full_url: filePath, localFallback: true });
        }
      });
    } catch (e) {
      resolve({ url: filePath, full_url: filePath, localFallback: true });
    }
  });
}

function exportPetPdf(petId) {
  return new Promise((resolve, reject) => {
    const userDir = wx.env && wx.env.USER_DATA_PATH;
    const opts = {
      url: `${getBaseUrl()}/api/pets/${petId}/export-pdf`,
      success(res) {
        try {
          const targetPath = (res && (res.filePath || res.tempFilePath)) || '';
          if (res && res.statusCode === 200 && targetPath) {
            wx.openDocument({
              filePath: targetPath,
              fileType: 'pdf',
              showMenu: true,
              success: () => resolve(targetPath),
              fail: (e) => reject(new Error((e && e.errMsg) || '打开就诊 PDF 失败'))
            });
          } else {
            reject(new Error(`导出 PDF 失败 (${res ? res.statusCode : 'empty'})`));
          }
        } catch (err) {
          reject(new Error((err && err.message) || 'PDF 处理失败'));
        }
      },
      fail(err) {
        reject(new Error((err && err.errMsg) || '下载 PDF 失败，请检查本地 FastAPI(8000) 是否启动'));
      }
    };
    if (userDir) {
      opts.filePath = `${userDir}/pet_card_${petId}_${Date.now()}.pdf`;
    }
    wx.downloadFile(opts);
  });
}

module.exports = {
  getBaseUrl,
  resolveMediaUrl,
  // Pets
  listPets: () => request('GET', '/api/pets'),
  createPet: (payload) => request('POST', '/api/pets', payload),
  updatePet: (id, payload) => request('PATCH', `/api/pets/${id}`, payload),
  getPetCard: (id, view = 'owner') => request('GET', `/api/pets/${id}/card?view=${view}`),
  getPetStats: (id) => request('GET', `/api/pets/${id}/stats`),
  getWeightTrend: (id) => request('GET', `/api/pets/${id}/weight-trend`),
  exportPetPdf,

  // Records
  listRecords: (petId, category = 'all') =>
    request('GET', `/api/records?pet_id=${encodeURIComponent(petId || '')}&category=${encodeURIComponent(category)}`),
  createRecord: (payload) => request('POST', '/api/records', payload),
  uploadPhoto,

  // Reminders
  listReminders: (petId = '', status = 'all') =>
    request('GET', `/api/reminders?pet_id=${encodeURIComponent(petId)}&status=${encodeURIComponent(status)}`),
  createReminder: (payload) => request('POST', '/api/reminders', payload),
  reminderAction: (id, payload) => request('POST', `/api/reminders/${id}/action`, payload),

  // AI Triage
  runAiTriage: (payload) => request('POST', '/api/ai/triage', payload),
  listAiHistory: (petId = '') => request('GET', `/api/ai/triage/history?pet_id=${encodeURIComponent(petId)}`),
  saveTriageRecord: (logId) => request('POST', `/api/ai/triage/${logId}/save-record`, {}),
  createTriageReminder: (logId, payload = {}) => request('POST', `/api/ai/triage/${logId}/create-reminder`, payload),

  // Community & Local
  listPosts: (postType = 'all') => request('GET', `/api/posts?post_type=${encodeURIComponent(postType)}`),
  createPost: (payload) => request('POST', '/api/posts', payload),
  likePost: (id) => request('POST', `/api/posts/${id}/like`, {}),
  createComment: (postId, payload) => request('POST', `/api/posts/${postId}/comments`, payload),
  saveCommentToPet: (commentId, payload) => request('POST', `/api/comments/${commentId}/save-to-pet`, payload),
  listLocalGroups: () => request('GET', '/api/local/groups'),
  toggleJoinGroup: (id) => request('POST', `/api/local/groups/${id}/join`, {}),
  listEvents: () => request('GET', '/api/events'),
  getEventDetail: (id) => request('GET', `/api/events/${id}`),
  registerEvent: (id, payload) => request('POST', `/api/events/${id}/register`, payload),
  checkinEvent: (id, payload) => request('POST', `/api/events/${id}/checkin`, payload),

  // Pet Discussion Groups
  listDiscussions: (species = 'all', joinedOnly = false, search = '') =>
    request(
      'GET',
      `/api/discussions?species=${encodeURIComponent(species)}&joined_only=${joinedOnly ? 'true' : 'false'}&search=${encodeURIComponent(search)}`
    ),
  createDiscussion: (payload) => request('POST', '/api/discussions', payload),
  getDiscussionDetail: (id) => request('GET', `/api/discussions/${id}`),
  toggleJoinDiscussion: (id) => request('POST', `/api/discussions/${id}/join`, {}),
  postDiscussionMessage: (id, payload) => request('POST', `/api/discussions/${id}/messages`, payload),
  saveDiscussionMsgToPet: (msgId, payload) => request('POST', `/api/discussions/messages/${msgId}/save-to-pet`, payload)
};
