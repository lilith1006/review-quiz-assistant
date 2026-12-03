# 平台侧记录

代码在 `src/`，这个目录只放「作品确实在扣子平台上搭建并部署过」的证据。

## 建议放这两张图

1. `deploy-success.png`：扣子项目部署成功页（能看到项目名 `review-quiz-bot` 和线上域名）
2. `build-log.png`：一次构建成功的日志

## 项目信息

| 项 | 内容 |
| --- | --- |
| 平台 | 扣子编程（Coze Coding） |
| 项目名 | review-quiz-bot |
| 线上地址 | https://x33c3778ss.coze.site |
| 运行时 | Next.js 16 + PostgreSQL + 扣子模型 / 搜索 / 存储 |

## 说明

导出源码里没有 `scripts/` 目录，所以本仓库把 `package.json` 的脚本改成了 `next dev / build / start`。平台的构建流程在扣子侧执行，不依赖仓库里的脚本。
