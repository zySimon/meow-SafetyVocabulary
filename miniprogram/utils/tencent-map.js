// miniprogram/utils/tencent-map.js
// 腾讯位置服务（Tencent Map WebService API）+ 微信原生腾讯地图 <map> 辅助工具
// 使用说明：在腾讯位置服务控制台 (https://lbs.qq.com/) 申请小程序 Key 后，
// 填入下方 DEFAULT_TENCENT_MAP_KEY 或在 app.js globalData.tencentMapKey 中配置，
// 并在小程序后台配置合法域名 https://apis.map.qq.com。
// 未填写 Key 时，微信原生 <map> 地图仍可完整渲染，距离与路径会自动使用高精度球面公式兜底。

const DEFAULT_TENCENT_MAP_KEY = ''; // TODO: 替换为你的腾讯地图 Key（如：XXXX-XXXX-XXXX-XXXX-XXXX-XXXX）

const TENCENT_API = {
  REGEO: 'https://apis.map.qq.com/ws/geocoder/v1/',
  DISTANCE: 'https://apis.map.qq.com/ws/distance/v1/matrix',
  WALKING: 'https://apis.map.qq.com/ws/direction/v1/walking/'
};

function getMapKey() {
  try {
    const app = getApp();
    if (app && app.globalData && app.globalData.tencentMapKey) {
      return String(app.globalData.tencentMapKey).trim();
    }
  } catch (e) {
    // ignore
  }
  try {
    const stored = wx.getStorageSync('tencentMapKey');
    if (stored) return String(stored).trim();
  } catch (e) {
    // ignore
  }
  return DEFAULT_TENCENT_MAP_KEY;
}

function haversineDistanceMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return Math.round(R * c);
}

function formatDistance(meters) {
  const m = Math.max(0, Math.round(Number(meters) || 0));
  if (m < 1000) return `${m} 米`;
  return `${(m / 1000).toFixed(2)} 公里`;
}

// 计算从主人到宠物的方位角（0-360°）与中文方向文案，用于页内寻宠指南针导航
function calcBearingInfo(fromLat, fromLng, toLat, toLng) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const toDeg = (rad) => (rad * 180) / Math.PI;
  const lat1 = toRad(Number(fromLat));
  const lat2 = toRad(Number(toLat));
  const dLng = toRad(Number(toLng) - Number(fromLng));
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  const degrees = (Math.round(toDeg(Math.atan2(y, x))) + 360) % 360;
  const dirs = ['正北方向', '东北方向', '正东方向', '东南方向', '正南方向', '西南方向', '正西方向', '西北方向'];
  const idx = Math.round(degrees / 45) % 8;
  return { degrees, directionText: dirs[idx] };
}

// 腾讯地图路径规划 polyline 坐标解压算法
function decompressTencentPolyline(coors) {
  if (!Array.isArray(coors) || coors.length < 2) return [];
  const kr = 1000000;
  const decoded = coors.slice();
  for (let i = 2; i < decoded.length; i++) {
    decoded[i] = Number(decoded[i - 2]) + Number(decoded[i]) / kr;
  }
  const points = [];
  for (let i = 0; i < decoded.length - 1; i += 2) {
    points.push({ latitude: decoded[i], longitude: decoded[i + 1] });
  }
  return points;
}

function reverseGeocode(lat, lng) {
  const key = getMapKey();
  if (!key) {
    return Promise.resolve({
      address: '',
      provider: 'fallback',
      configured: false
    });
  }
  return new Promise((resolve) => {
    try {
      wx.request({
        url: TENCENT_API.REGEO,
        method: 'GET',
        timeout: 4000,
        data: { location: `${lat},${lng}`, key, get_poi: 1 },
        success(res) {
          try {
            const body = res && res.data;
            if (body && body.status === 0 && body.result) {
              const formatted = body.result.formatted_addresses || {};
              resolve({
                address: formatted.recommend || body.result.address || '',
                provider: 'tencent_map',
                configured: true
              });
              return;
            }
          } catch (e) {}
          resolve({ address: '', provider: 'fallback', configured: true });
        },
        fail() {
          resolve({ address: '', provider: 'fallback', configured: true });
        }
      });
    } catch (e) {
      resolve({ address: '', provider: 'fallback', configured: true });
    }
  });
}

function calcWalkingRoute(fromLat, fromLng, toLat, toLng) {
  const fallbackDist = haversineDistanceMeters(fromLat, fromLng, toLat, toLng);
  const fallbackMin = Math.max(1, Math.round(fallbackDist / 72));
  const fallbackLine = [
    { latitude: Number(fromLat), longitude: Number(fromLng) },
    { latitude: Number(toLat), longitude: Number(toLng) }
  ];

  const key = getMapKey();
  if (!key || fallbackDist > 20000) {
    return Promise.resolve({
      distance_m: fallbackDist,
      distance_label: formatDistance(fallbackDist),
      walk_minutes: fallbackMin,
      points: fallbackLine,
      source: 'haversine'
    });
  }

  return new Promise((resolve) => {
    try {
      wx.request({
        url: TENCENT_API.WALKING,
        method: 'GET',
        timeout: 4500,
        data: {
          from: `${fromLat},${fromLng}`,
          to: `${toLat},${toLng}`,
          key
        },
        success(res) {
          try {
            const body = res && res.data;
            const route = body && body.status === 0 && body.result && body.result.routes && body.result.routes[0];
            if (route) {
              const pts = decompressTencentPolyline(route.polyline);
              const dist = Math.round(route.distance || fallbackDist);
              const mins = Math.max(1, Math.round(route.duration || fallbackMin));
              resolve({
                distance_m: dist,
                distance_label: formatDistance(dist),
                walk_minutes: mins,
                points: pts.length >= 2 ? pts : fallbackLine,
                source: 'tencent_map_walking'
              });
              return;
            }
          } catch (e) {}
          resolve({
            distance_m: fallbackDist,
            distance_label: formatDistance(fallbackDist),
            walk_minutes: fallbackMin,
            points: fallbackLine,
            source: 'haversine'
          });
        },
        fail() {
          resolve({
            distance_m: fallbackDist,
            distance_label: formatDistance(fallbackDist),
            walk_minutes: fallbackMin,
            points: fallbackLine,
            source: 'haversine'
          });
        }
      });
    } catch (e) {
      resolve({
        distance_m: fallbackDist,
        distance_label: formatDistance(fallbackDist),
        walk_minutes: fallbackMin,
        points: fallbackLine,
        source: 'haversine'
      });
    }
  });
}

function getOwnerLocation() {
  return new Promise((resolve) => {
    try {
      wx.getLocation({
        type: 'gcj02',
        success(res) {
          resolve({
            lat: Number(res.latitude),
            lng: Number(res.longitude),
            realGps: true
          });
        },
        fail() {
          // 开发者工具或未授权定位时，使用默认徐汇滨江坐标顺滑演示
          resolve({
            lat: 31.1818,
            lng: 121.4578,
            realGps: false
          });
        }
      });
    } catch (e) {
      resolve({
        lat: 31.1818,
        lng: 121.4578,
        realGps: false
      });
    }
  });
}

function openTencentNavigation(lat, lng, name, address) {
  return new Promise((resolve, reject) => {
    try {
      wx.openLocation({
        latitude: Number(lat),
        longitude: Number(lng),
        name: name || '宠物实时位置',
        address: address || '智能项圈 GPS 实时定位点',
        scale: 17,
        success: () => resolve(true),
        fail: (err) => reject(new Error((err && err.errMsg) || '打开地图导航失败'))
      });
    } catch (e) {
      reject(e);
    }
  });
}

module.exports = {
  TENCENT_API,
  getMapKey,
  haversineDistanceMeters,
  formatDistance,
  calcBearingInfo,
  reverseGeocode,
  calcWalkingRoute,
  getOwnerLocation,
  openTencentNavigation
};
