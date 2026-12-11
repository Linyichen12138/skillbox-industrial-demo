# SkillBox 工业版 · 智能手机无人工厂多机器人监管平台

面向智能手机无人工厂（6 空间车间 × 4 台异构工业机器人 × 5 项工业技能）的独立静态交互原型，采用原生 ES 模块构建，无需打包即可离线运行。

## 本地运行与测试
- 启动本地预览：`npm run serve`（访问 `http://localhost:8772/`）
- 运行全部自动化守卫测试：`npm test`

## 第一视角 MP4 视频渐进接入
将生成的 4 段 720p H.264 静音 MP4 放入 `assets/pov/`：
- `r1-pick.mp4`（1 号取箱）
- `r1-corridor.mp4`（1 号主通道运箱）
- `r1-place.mp4`（1 号放箱落桌）
- `r2-sort.mp4`（2 号手机分拣装盒）

执行 `npm run scan:videos` 自动更新 `src/data/video-manifest.js`，页面无需改动即可自动播放（无视频时自动展示高清静态首帧）。
