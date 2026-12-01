# 部署说明

## 一、Vercel（推荐用于快速上线验证）

1. 用 GitHub 账号登录 [Vercel](https://vercel.com)
2. Add New → Project → 导入 `LiboPM/shanghai-travel-map`
3. 配置（一般自动识别，无需修改）：
   - Framework Preset：Vite
   - Build Command：`npm run build`
   - Output Directory：`dist`
   - Node.js 版本：18 或以上
4. Deploy，完成后会得到 `https://<项目名>.vercel.app`
5. 以后每次 `git push` 到 `main`，Vercel 会自动重新构建和发布

绑定自定义域名：Vercel 项目 → Settings → Domains，按提示在域名服务商处添加 CNAME 记录。

## 二、其他境外静态托管

Cloudflare Pages、Netlify、GitHub Pages 都可以，构建命令 `npm run build`，发布目录 `dist`。不需要路由改写规则（深链接用的是 hash）。

## 三、国内静态托管（面向大陆用户）

1. 本地或 CI 执行 `npm run build`
2. 把 `dist/` 里的全部文件上传到对象存储（腾讯云 COS / 阿里云 OSS / 华为云 OBS），开启「静态网站托管」
3. 绑定自有域名并接入 CDN
4. **前提：域名必须完成 ICP 备案**（个人可办，一般一到两周）

## 上线后自测清单

- [ ] 手机 4G/5G 网络下能打开，底图正常加载
- [ ] 微信里点链接能正常打开（未被拦截）
- [ ] https 下「我的位置」能定位
- [ ] `#p=bund`、`#r=old-city` 这类分享链接能直接打开对应内容
- [ ] 自动游览动画流畅
