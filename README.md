# DefaultMap

一款基于 **Material 3** 官方 UI 组件构建的隐私优先 3D 地图应用，支持 **Android APK** 与 **Web 网页端**，并支持三种可切换的地图源。

## ✨ 功能特性

- **3D 地图**：倾斜视角、建筑立体渲染、朝向指示
- **多地图源**：OpenStreetMap（免费无需密钥）、百度地图、腾讯地图，一键切换
- **智能搜索**：地点/地址搜索，支持语音输入（Web Speech API）
- **附近搜索**：充电站、美食、购物、咖啡厅、地铁站、快餐、便利店、网吧
- **地图模式**：探索、驾车、公共交通、卫星
- **位置功能**：共享位置、标记位置、快速定位
- **你的指南**：完整使用引导
- **离线地图**：当前视野瓦片缓存
- **车辆管理**：加密保存车辆信息
- **报告问题**：一键发送至 3805278668@qq.com
- **条款与条件**
- **隐私优先**：所有数据仅存于设备本地，重要数据（标记/车辆/API 密钥）使用 AES-256 加密，可选 PIN 锁屏

## 🗺️ 地图源与坐标系

应用内部统一使用 WGS84 坐标，并根据所选地图源自动转换：

| 地图源 | 坐标系 | 密钥 |
|--------|--------|------|
| OpenStreetMap (MapLibre) | WGS84 | 无需 |
| 百度地图 (BMapGL) | BD09 | 需填写 AK |
| 腾讯地图 (TMap GL) | GCJ02 | 需填写 Key |

> 百度/腾讯密钥在「切换地图源」页面填写，经加密后保存在本机。

## 🛠️ 技术栈

- 构建工具：Vite 6
- UI：Material Web Components (`@material/web`) + Material Symbols 本地字体
- 地图：MapLibre GL JS / 百度地图 JavaScript API GL / 腾讯地图 JavaScript API GL
- 加密：Web Crypto API (AES-GCM / PBKDF2)
- 跨平台：Capacitor 7

## 📦 构建

```bash
pnpm install
pnpm run build              # 生成 Web 端 dist/
npx cap sync android
cd android && gradle assembleDebug   # 生成 APK
```

Web 端位于 `dist/`，APK 位于 `android/app/build/outputs/apk/debug/`。

## 📄 许可

本项目仅供学习和个人使用。地图数据版权归各地图服务商所有。
