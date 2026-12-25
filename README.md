# 练习册84

84 天哑铃训练、饮食和恢复打卡。给 iPhone 主屏幕用的网页 App（PWA）：可离线，没有账号，记录只存在手机里。

## 装到 iPhone

1. 用 **Safari** 打开发布后的网址。
2. 点分享按钮，选“添加到主屏幕”。
3. 以后只从主屏幕图标打开。Safari 网页和主屏幕图标的数据可能是分开的，所以先安装再开始记录。

**更新**：推送新代码后网站自动更新，App 联网打开时会出现“有新版本”，点“更新”即可。更新只换程序，不动记录。

**备份**：数据不会自动同步。清除 Safari 数据、删掉图标或换手机都可能丢失记录。请在“我的 → 备份与数据”里定期导出 JSON，存到“文件”或 iCloud。恢复时会先核对条数，再整体覆盖。

## 本地运行

需要 Node 22 或更新版本。

```bash
npm install
npm run dev            # 开发，http://localhost:5173
npm test               # 单元测试
npm run build          # 类型检查并构建到 dist/
npm run preview        # 预览构建结果，http://localhost:4173
npm run e2e            # 端到端测试（先 build；第一次先运行 npx playwright install chromium）
npm run worker:check   # AI 代理的类型检查
```

## 发布到 GitHub Pages

1. 仓库的 Settings → Pages → Source 选 **GitHub Actions**（免费账号需要公开仓库）。
2. 推送到 `main`。`.github/workflows/deploy.yml` 会先跑全部测试，通过后才发布。

网址是 `https://<用户名>.github.io/<仓库名>/`。仓库里只有程序，没有你的打卡记录。

## 接入 AI 教练（可选）

默认是规则助手：离线、免费、不是 AI。想换成 Claude，需要部署 `server/` 里的代理。密钥只放在服务端，不要写进代码、App 或聊天。

1. 在 [Claude Console](https://platform.claude.com/) 创建 API 密钥，并设好消费上限。按用量收费。
2. 注册 Cloudflare，确认 `server/wrangler.toml` 的 `ALLOWED_ORIGIN` 是你网页的域名。
3. 在电脑上运行：

   ```bash
   npm install
   cd server
   npx wrangler@4 login
   npx wrangler@4 deploy
   npx wrangler@4 secret put ANTHROPIC_API_KEY   # 粘贴密钥
   npx wrangler@4 secret put APP_TOKEN           # 自己定一串长口令
   ```

4. 在 App“我的 → 教练设置”填代理地址和同一个口令。启用前会列出要发送的数据，同意后才会发送。

说明：

- 默认模型写在 `server/worker.ts`，要求 API 组织允许 30 天数据保留。想换模型，在 `[vars]` 里加 `MODEL = "..."`。
- 已开启服务端备用模型：主模型因安全策略拒答时，会自动换另一个 Claude 模型重答，按实际使用的模型计费。
- 断网、超时或出错时会说明原因并改用规则助手，不会写入数据。AI 只能生成预览，点确认才写入。

## 已知限制

- 锁屏或切到后台时，网页不能准时响铃。计时按真实时间推算，回来后会自动校正。
- 食物营养是通用估算，不是品牌标签，可按包装修改。
- App 不能代替医生。胸痛、晕厥、呼吸困难请立即就医。

## 代码结构

| 位置 | 内容 |
|---|---|
| `src/data` | 84 天计划、动作、食物和食谱 |
| `src/domain` | 纯逻辑：排期与冲突、加重条件、营养、统计、复盘 |
| `src/store` | IndexedDB 读写、备份与迁移 |
| `src/coach` | 规则助手、工具契约、AI 接口 |
| `src/ui` | 界面 |
| `server` | AI 代理（Cloudflare Worker） |
| `tests` | 单元测试与端到端测试 |
